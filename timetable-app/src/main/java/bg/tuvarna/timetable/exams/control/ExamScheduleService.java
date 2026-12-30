package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.score.analysis.ConstraintAnalysis;
import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.ScoreAnalysisFetchPolicy;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverConfigOverride;
import ai.timefold.solver.core.api.solver.SolverManager;
import ai.timefold.solver.core.api.solver.SolverStatus;
import bg.tuvarna.timetable.exams.entity.ExamMove;
import bg.tuvarna.timetable.exams.entity.ExamMoveResult;
import bg.tuvarna.timetable.exams.entity.ExamPlacement;
import bg.tuvarna.timetable.exams.entity.ExamPlaces;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSessionInfo;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import bg.tuvarna.timetable.exams.entity.RunNotSolvedException;
import bg.tuvarna.timetable.exams.entity.Semester;
import bg.tuvarna.timetable.exams.entity.WeeklyCheck;
import bg.tuvarna.timetable.planning.control.PlanningMetrics;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import bg.tuvarna.timetable.requests.entity.TraceParent;
import bg.tuvarna.timetable.settings.entity.PeriodLimit;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.opentelemetry.context.Context;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Named;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.jspecify.annotations.Nullable;

/**
 * Imports exam sessions, runs the exam solver for them in the background and keeps each run, its
 * best schedule and its publication (F8, F13, F14, F15), as {@code TimetableService} does for
 * weekly timetables.
 */
@ApplicationScoped
public class ExamScheduleService {

  private static final Logger LOG = Logger.getLogger(ExamScheduleService.class);
  private static final TypeReference<List<ExamPlacement>> PLACEMENTS = new TypeReference<>() {};
  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd.MM.yyyy 'г.'");

  private final SolverManager<ExamSchedule, UUID> solverManager;
  private final SolutionManager<ExamSchedule, HardSoftScore> solutionManager;
  private final ExamService exams;
  private final RoomCatalog rooms;
  private final PublishedTimetables timetables;
  private final ExamStore store;
  private final ObjectMapper mapper;
  private final PlanningMetrics metrics;
  private final int defaultTimeLimitSeconds;
  private final Clock clock = Clock.systemUTC();

  /** Best schedule of each run that is still solving. */
  private final Map<UUID, ExamSchedule> live = new ConcurrentHashMap<>();

  public ExamScheduleService(
      @Named("exams") SolverManager<ExamSchedule, UUID> solverManager,
      ExamService exams,
      RoomCatalog rooms,
      PublishedTimetables timetables,
      ExamStore store,
      ObjectMapper mapper,
      PlanningMetrics metrics,
      @ConfigProperty(name = "timetable.solver.time-limit-seconds", defaultValue = "60")
          int defaultTimeLimitSeconds) {
    this.solverManager = solverManager;
    this.solutionManager = SolutionManager.create(solverManager);
    this.exams = exams;
    this.rooms = rooms;
    this.timetables = timetables;
    this.store = store;
    this.mapper = mapper;
    this.metrics = metrics;
    this.defaultTimeLimitSeconds = defaultTimeLimitSeconds;
  }

  /** Runs left as solving by a previous process can never finish. */
  void onStart(@Observes StartupEvent event) {
    int failed = store.failUnfinished(now(), "Прекъснато от рестарт");
    if (failed > 0) {
      LOG.infof("Marked %d interrupted exam runs as failed", failed);
    }
  }

  /**
   * Stores a session document after checking that it can be planned.
   *
   * @param name display name; a Bulgarian name from the session's kind, study form and dates when
   *     empty
   * @throws IllegalArgumentException when the document cannot be planned, naming the reason
   */
  public ExamSessionInfo importSession(ExamSessionInput input, @Nullable String name) {
    ExamSessionInput.Session session = input.session();
    if (session.lastDay().isBefore(session.firstDay())) {
      throw new IllegalArgumentException("session.lastDay е преди session.firstDay");
    }
    PeriodLimit.check("Изпитна сесия", session.firstDay(), session.lastDay());
    List<Room> catalog = rooms.rooms();
    ExamSchedule problem = exams.problem(input, catalog);
    if (problem.getSlots().isEmpty()) {
      throw new IllegalArgumentException("session: няма изпитни дни между firstDay и lastDay");
    }
    ExamProblemBuilder.requireKnownNames(input, catalog);
    String display = name == null || name.isBlank() ? defaultName(session) : name.strip();
    ExamStore.StoredSession stored =
        new ExamStore.StoredSession(
            UUID.randomUUID(), display, now(), input.exams().size(), write(input));
    store.saveSession(stored);
    return info(stored.id(), stored.name(), stored.importedAt(), stored.examCount(), session);
  }

  /** Imported sessions, newest first. */
  public List<ExamSessionInfo> sessions() {
    return store.sessions().stream().map(this::info).toList();
  }

  /** Whether a session with this id is imported. */
  public boolean hasSession(UUID id) {
    return !store.sessions(Set.of(id)).isEmpty();
  }

  /** The sessions of these runs by id; each session is read once (#561). */
  public Map<UUID, ExamSessionInfo> sessionsOf(Collection<ExamRun> runs) {
    Set<UUID> ids = runs.stream().map(ExamRun::sessionId).collect(Collectors.toSet());
    return ids.isEmpty()
        ? Map.of()
        : store.sessions(ids).stream()
            .map(this::info)
            .collect(Collectors.toMap(ExamSessionInfo::id, Function.identity()));
  }

  /** "Редовна сесия, редовно обучение, 25.01.2027 г.–12.02.2027 г.", as the client writes it. */
  private static String defaultName(ExamSessionInput.Session session) {
    String kind =
        switch (session.kind()) {
          case REGULAR -> "Редовна сесия";
          case RESIT -> "Поправителна сесия";
        };
    String form =
        switch (session.studyForm()) {
          case FULL_TIME -> "редовно обучение";
          case PART_TIME -> "задочно обучение";
        };
    return "%s, %s, %s–%s"
        .formatted(kind, form, DAY.format(session.firstDay()), DAY.format(session.lastDay()));
  }

  private ExamSessionInfo info(ExamStore.SessionListing stored) {
    return info(
        stored.id(),
        stored.name(),
        stored.importedAt(),
        stored.examCount(),
        read(stored.settingsJson(), ExamSessionInput.Session.class));
  }

  private static ExamSessionInfo info(
      UUID id, String name, OffsetDateTime importedAt, int exams, ExamSessionInput.Session s) {
    return new ExamSessionInfo(
        id,
        name,
        importedAt,
        s.kind(),
        s.studyForm(),
        s.firstDay(),
        s.lastDay(),
        exams,
        s.academicYear(),
        Semester.byName(s.semester()).orElse(null));
  }

  /**
   * Starts solving a session in the background from nothing.
   *
   * @return the new run, or empty when the session does not exist
   */
  public Optional<ExamRun> start(UUID sessionId, @Nullable Integer timeLimitSeconds) {
    return start(sessionId, timeLimitSeconds, null);
  }

  /**
   * Starts solving a session in the background, around the classes of the weekly timetable
   * published last (E17, E18). What the run used of it is stored with the run. With a source the
   * exams start where that schedule has them now, and E19 keeps them there unless moving them pays
   * off (F2); a later change of the source does not touch the run.
   *
   * @param source the solved schedule of the same session to start from; empty for a fresh run
   * @return the new run, or empty when the session or the source does not exist
   * @throws IllegalArgumentException when the source belongs to another session, or the session
   *     cannot be planned, such as an agreed date that is closed by now
   * @throws bg.tuvarna.timetable.planning.entity.EditConflictException when the source is not
   *     solved
   */
  public Optional<ExamRun> start(
      UUID sessionId, @Nullable Integer timeLimitSeconds, @Nullable UUID source) {
    Optional<ExamSessionInput> document = document(sessionId);
    if (document.isEmpty()) {
      return Optional.empty();
    }
    if (source != null) {
      Optional<ExamRun> from = store.find(source);
      if (from.isEmpty()) {
        return Optional.empty();
      }
      from.get().requireSourceFor(sessionId);
    }
    ExamSchedule problem = exams.problem(document.get(), rooms.rooms());
    UsedTimetable weekly =
        timetables
            .newest()
            .map(published -> UsedTimetable.of(published, problem))
            .orElseGet(UsedTimetable::none);
    problem.setWeeklyClasses(weekly.weeklyClasses());
    if (source != null) {
      ExamPlacements.startFrom(problem, read(store.solutionJson(source).orElse("[]"), PLACEMENTS));
    }
    int limit = timeLimitSeconds == null ? defaultTimeLimitSeconds : timeLimitSeconds;
    UUID id = UUID.randomUUID();
    ExamRun run =
        ExamRun.started(id, sessionId, now(), limit, problem.getExams().size())
            .from(source)
            .withProgress(null, unassigned(problem));
    store.create(run, write(weekly));
    live.put(id, problem);
    // The solver's threads log and write the outbox event under the request's number (#314).
    String number = RequestNumber.current();
    // ... and in the trace of that request (ticket #315); no span inside the solver loop.
    Context trace = Context.current();
    LOG.infof(
        "Exam schedule %s started for session %s: %d exams, limit %d s%s",
        id,
        sessionId,
        problem.getExams().size(),
        limit,
        source == null ? "" : ", from schedule " + source);
    metrics.started(PlanningMetrics.Kind.EXAMS, id);
    solverManager
        .solveBuilder()
        .withProblemId(id)
        .withProblem(problem)
        .withBestSolutionEventConsumer(event -> live.put(id, event.solution()))
        .withFinalBestSolutionEventConsumer(event ->
            RequestNumber.within(
                number, () -> TraceParent.within(trace, () -> finish(id, event.solution()))))
        .withExceptionHandler((problemId, error) ->
            RequestNumber.within(number, () -> TraceParent.within(trace, () -> fail(id, error))))
        .withConfigOverride(
            new SolverConfigOverride<ExamSchedule>()
                .withTerminationSpentLimit(Duration.ofSeconds(limit)))
        .run();
    return Optional.of(run);
  }

  /** Stops a run early; the best schedule so far is kept. */
  public Optional<ExamRun> stop(UUID id) {
    Optional<ExamRun> run = store.find(id);
    if (run.isPresent() && run.get().status() == RunStatus.SOLVING) {
      boolean waiting = solverManager.getSolverStatus(id) == SolverStatus.SOLVING_SCHEDULED;
      metrics.stopped(PlanningMetrics.Kind.EXAMS, id);
      solverManager.terminateEarly(id);
      if (waiting) {
        Optional.ofNullable(live.get(id)).ifPresent(best -> finish(id, best));
      }
    }
    return find(id);
  }

  /** A run, with the live score while it is solving. */
  public Optional<ExamRun> find(UUID id) {
    return store.find(id).map(this::withLiveProgress);
  }

  /** Runs newest first; cancelled schedules are kept but only listed when asked for. */
  public List<ExamRun> list(boolean includeCancelled) {
    return store.list().stream()
        .filter(run -> includeCancelled || !run.isCancelled())
        .map(this::withLiveProgress)
        .toList();
  }

  /**
   * Publishes a solved draft for everyone; an older published schedule of the same session is
   * cancelled.
   *
   * @param by who publishes it
   * @throws bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException when the run is not
   *     a solved draft
   */
  public Optional<ExamRun> publish(UUID id, String by) {
    return store.transition(id, Publication.Action.PUBLISH, by, now()).map(this::withLiveProgress);
  }

  /**
   * Withdraws a published schedule; it is kept but no longer listed by default.
   *
   * @param by who cancels it
   * @throws bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException when the run is not
   *     published
   */
  public Optional<ExamRun> cancel(UUID id, String by) {
    return store.transition(id, Publication.Action.CANCEL, by, now()).map(this::withLiveProgress);
  }

  /**
   * The best schedule of a run so far (while solving) or its stored schedule, which does not depend
   * on the academic calendar (#534) or the weekly timetable of today.
   */
  public Optional<ExamSchedule> schedule(UUID id) {
    return store
        .find(id)
        .flatMap(run -> {
          // A run that has just ended is read from the store: its live schedule still knows its
          // start, so E19 would add points that the stored score does not have.
          ExamSchedule best = run.status() == RunStatus.SOLVING ? live.get(id) : null;
          return best == null ? storedSchedule(run) : Optional.of(best);
        });
  }

  /**
   * The stored schedule of a run with its placements only: no score and no weekly classes (#970). A
   * new object, which only the caller has.
   */
  public Optional<ExamSchedule> placements(UUID id) {
    return store
        .find(id)
        .flatMap(run -> document(run.sessionId()).map(input -> placements(run, input)));
  }

  private ExamSchedule placements(ExamRun run, ExamSessionInput input) {
    ExamSchedule schedule = exams.problemToRead(input, rooms.rooms());
    store
        .solutionJson(run.id())
        .ifPresent(json -> ExamPlacements.apply(schedule, read(json, PLACEMENTS)));
    return schedule;
  }

  /** The stored schedule of a run as a new object, which only the caller has. */
  private Optional<ExamSchedule> storedSchedule(ExamRun run) {
    return document(run.sessionId()).map(input -> storedSchedule(run, input));
  }

  private ExamSchedule storedSchedule(ExamRun run, ExamSessionInput input) {
    ExamSchedule schedule = placements(run, input);
    usedTimetable(run.id()).ifPresent(used -> schedule.setWeeklyClasses(used.weeklyClasses()));
    solutionManager.update(schedule);
    return schedule;
  }

  private Optional<UsedTimetable> usedTimetable(UUID id) {
    return store.weeklyTimetableJson(id).map(json -> read(json, UsedTimetable.class));
  }

  /**
   * Moves one exam by hand, with the placed exams of its sitting when the time is new, and
   * calculates the new score without solving (F2, F8, F15). A preview only calculates; otherwise
   * the change is saved and the version raised.
   *
   * @return the result, or empty when the run does not exist
   * @throws IllegalArgumentException when the exam may not take the time or room
   * @throws bg.tuvarna.timetable.planning.entity.EditConflictException when the run is not a solved
   *     draft or the version is not the stored one, also for a preview
   */
  public Optional<ExamMoveResult> move(UUID id, ExamMove move, boolean preview) {
    Optional<ExamRun> run = store.find(id);
    run.ifPresent(found -> found.requireEditable(move.version()));
    return run.flatMap(
        found -> document(found.sessionId()).map(input -> move(found, input, move, preview)));
  }

  private ExamMoveResult move(ExamRun run, ExamSessionInput input, ExamMove move, boolean preview) {
    ExamSchedule schedule = storedSchedule(run, input);
    ScoreAnalysis<HardSoftScore> before = solutionManager.analyze(schedule);
    ExamMoves.apply(schedule, move, ExamMoves.Agreed.of(input), exams.nonTeachingDays(schedule));
    ScoreAnalysis<HardSoftScore> after = solutionManager.analyze(schedule);
    int unassigned = unassigned(schedule);
    String score = after.score().toString();
    int version = run.version();
    if (!preview) {
      String placements = write(ExamPlacements.of(schedule));
      version =
          store.saveEdit(run.id(), move.version(), score, placements, unassigned).orElseThrow();
    }
    return new ExamMoveResult(
        before.score().toString(),
        score,
        after.score().isFeasible() && unassigned == 0,
        !preview,
        version,
        ExamExplainer.changes(before, after),
        ExamExplainer.explain(after));
  }

  /**
   * Where one exam of a solved draft may be moved by hand (F2, F8); nothing is stored.
   *
   * @return the places, or empty when the run does not exist
   * @throws IllegalArgumentException when the schedule has no such exam
   * @throws bg.tuvarna.timetable.planning.entity.EditConflictException when the run is not a solved
   *     draft
   */
  public Optional<ExamPlaces> places(UUID id, String examId) {
    Optional<ExamRun> run = store.find(id);
    run.ifPresent(ExamRun::requireDraft);
    return run.flatMap(
        found -> document(found.sessionId()).map(input -> places(found, input, examId)));
  }

  private ExamPlaces places(ExamRun run, ExamSessionInput input, String examId) {
    ExamSchedule schedule = storedSchedule(run, input);
    return ExamMoves.places(
        schedule, examId, ExamMoves.Agreed.of(input), exams.nonTeachingDays(schedule));
  }

  /** The rules that make up the score of a run's schedule, broken hard ones first (F15). */
  public Optional<List<ExamViolation>> violations(UUID id) {
    return schedule(id).map(exams::explain);
  }

  /**
   * The teachers' wishes a solved run does not meet, each with the reason (F9, F15). They are
   * worked out on a schedule of their own, never on the live one that the solver and other requests
   * share.
   *
   * @throws RunNotSolvedException when the run is still solving or has failed
   */
  public Optional<List<IgnoredPreference>> ignoredWishes(UUID id) {
    Optional<ExamRun> run = store.find(id);
    if (run.isPresent() && run.get().status() != RunStatus.SOLVED) {
      throw new RunNotSolvedException(run.get().status());
    }
    return run.flatMap(this::storedSchedule).map(exams::ignoredPreferences);
  }

  /**
   * The weekly timetable a run was planned around, in whatever state the run is, and the examiners
   * who could not be checked (F13, F15).
   */
  public Optional<WeeklyCheck> weeklyCheck(UUID id) {
    return store
        .find(id)
        .map(
            run -> usedTimetable(id).map(UsedTimetable::check).orElseGet(WeeklyCheck::notRecorded));
  }

  private Optional<ExamSessionInput> document(UUID sessionId) {
    return store.session(sessionId).map(stored -> read(stored.inputJson(), ExamSessionInput.class));
  }

  private ExamRun withLiveProgress(ExamRun run) {
    ExamSchedule best = live.get(run.id());
    if (best == null || run.status() != RunStatus.SOLVING) {
      return run;
    }
    HardSoftScore score = best.getScore();
    return run.withProgress(score == null ? null : score.toString(), unassigned(best));
  }

  /** Stores the end of a run once, even when the solver and {@link #stop} both report it. */
  synchronized void finish(UUID id, ExamSchedule schedule) {
    Optional<ExamRun> run = solving(id);
    if (run.isEmpty()) {
      return;
    }
    try {
      boolean fromSource = run.get().sourceId() != null;
      HardSoftScore points = fromSource ? scoreWithoutStart(schedule) : schedule.getScore();
      String score = points == null ? null : points.toString();
      store.finish(
          id,
          RunStatus.SOLVED,
          now(),
          score,
          write(ExamPlacements.of(schedule)),
          null,
          unassigned(schedule),
          fromSource ? ExamPlacements.moved(schedule) : null);
      metrics.finished(PlanningMetrics.Kind.EXAMS, id, points);
      LOG.infof("Exam schedule %s solved: %s", id, score);
    } catch (RuntimeException e) {
      fail(id, e);
    } finally {
      live.remove(id);
    }
  }

  /** Stores the failure of a run once; a run that has already ended keeps its end. */
  synchronized void fail(UUID id, Throwable error) {
    if (solving(id).isEmpty()) {
      return;
    }
    LOG.errorf(error, "Exam schedule %s failed", id);
    metrics.failed(PlanningMetrics.Kind.EXAMS, id);
    live.remove(id);
    int examCount = store.find(id).map(ExamRun::examCount).orElse(0);
    store.finish(
        id, RunStatus.FAILED, now(), null, null, String.valueOf(error.getMessage()), examCount);
  }

  /**
   * The score without the points of E19. A stored schedule does not know where its run started, so
   * with them the score would differ from the sum of the violations and from a fresh run's.
   */
  private HardSoftScore scoreWithoutStart(ExamSchedule schedule) {
    ScoreAnalysis<HardSoftScore> analysis =
        solutionManager.analyze(schedule, ScoreAnalysisFetchPolicy.FETCH_SHALLOW);
    return analysis.constraintAnalyses().stream()
        .filter(rule -> rule.constraintRef().constraintName().equals(ExamRule.KEEP_PLACEMENT.id()))
        .map(ConstraintAnalysis::score)
        .reduce(analysis.score(), HardSoftScore::subtract);
  }

  /** The run while it is still solving. */
  private Optional<ExamRun> solving(UUID id) {
    return store.find(id).filter(run -> run.status() == RunStatus.SOLVING);
  }

  private OffsetDateTime now() {
    return OffsetDateTime.now(clock);
  }

  static int unassigned(ExamSchedule schedule) {
    return (int)
        schedule.getExams().stream()
            .filter(exam -> exam.getSlot() == null || exam.getRoom() == null)
            .count();
  }

  private String write(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }

  private <T> T read(String json, Class<T> type) {
    try {
      return mapper.readValue(json, type);
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }

  private <T> T read(String json, TypeReference<T> type) {
    try {
      return mapper.readValue(json, type);
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }
}
