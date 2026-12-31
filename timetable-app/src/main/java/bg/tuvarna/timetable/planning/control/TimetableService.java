package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverConfigOverride;
import ai.timefold.solver.core.api.solver.SolverManager;
import ai.timefold.solver.core.api.solver.SolverStatus;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.AvailabilitySlot;
import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.LessonMatches;
import bg.tuvarna.timetable.planning.entity.LiftedCommitment;
import bg.tuvarna.timetable.planning.entity.Move;
import bg.tuvarna.timetable.planning.entity.MoveResult;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RoomChoice;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Substitution;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableDiff;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import bg.tuvarna.timetable.requests.entity.TraceParent;
import bg.tuvarna.timetable.settings.control.SettingsStore;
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
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import org.jspecify.annotations.Nullable;

/** Runs the solver for a dataset and keeps track of each run and its best solution. */
@ApplicationScoped
public class TimetableService {

  private static final Logger LOG = Logger.getLogger(TimetableService.class);
  private static final TypeReference<List<Assignment>> ASSIGNMENTS = new TypeReference<>() {};

  private final SolverManager<Timetable, UUID> solverManager;
  private final SolutionManager<Timetable, HardSoftScore> solutionManager;
  private final DatasetService datasets;
  private final RoomCatalog rooms;
  private final ConstraintWeights weights;
  private final TimetableStore store;
  private final ObjectMapper mapper;
  private final int defaultTimeLimitSeconds;
  private final SettingsStore settings;
  private final DailyHours dailyHours;
  private final AvailabilityStore availability;
  private final LiftedCommitmentStore commitments;
  private final PlanningMetrics metrics;
  private final Clock clock = Clock.systemUTC();

  /** Best solution of each run that is still solving. */
  private final Map<UUID, Timetable> live = new ConcurrentHashMap<>();

  public TimetableService(
      @Named("timetable") SolverManager<Timetable, UUID> solverManager,
      DatasetService datasets,
      RoomCatalog rooms,
      ConstraintWeights weights,
      TimetableStore store,
      ObjectMapper mapper,
      SettingsStore settings,
      DailyHours dailyHours,
      AvailabilityStore availability,
      LiftedCommitmentStore commitments,
      PlanningMetrics metrics,
      @ConfigProperty(name = "timetable.solver.time-limit-seconds", defaultValue = "60")
          int defaultTimeLimitSeconds) {
    this.settings = settings;
    this.dailyHours = dailyHours;
    this.availability = availability;
    this.commitments = commitments;
    this.metrics = metrics;
    this.solverManager = solverManager;
    // Two named solvers (ADR 0012): the score analysis comes from the weekly one.
    this.solutionManager = SolutionManager.create(solverManager);
    this.datasets = datasets;
    this.rooms = rooms;
    this.weights = weights;
    this.store = store;
    this.mapper = mapper;
    this.defaultTimeLimitSeconds = defaultTimeLimitSeconds;
  }

  /** Runs left as solving by a previous process can never finish. */
  void onStart(@Observes StartupEvent event) {
    int failed = store.failUnfinished(OffsetDateTime.now(clock), "Прекъснато от рестарт");
    if (failed > 0) {
      LOG.infof("Marked %d interrupted runs as failed", failed);
    }
  }

  /**
   * Starts solving a dataset in the background.
   *
   * @return the new run, or empty when the dataset does not exist
   */
  public Optional<TimetableRun> start(UUID datasetId, @Nullable Integer timeLimitSeconds) {
    return start(datasetId, timeLimitSeconds, null);
  }

  /**
   * Starts solving a dataset in the background, from nothing or, with a source, from that timetable
   * (F2): its classes start where they are, pinned classes stay there, and the stability rule (R15)
   * keeps the rest where they are unless moving them pays off. The source may be of another import:
   * then the weekly classes are recognised by content, and all other classes start unplaced.
   *
   * @param source the timetable to start from; empty for a fresh run
   * @return the new run, or empty when the dataset or the source does not exist
   * @throws EditConflictException when the source is not solved
   */
  public Optional<TimetableRun> start(
      UUID datasetId, @Nullable Integer timeLimitSeconds, @Nullable UUID source) {
    Optional<Timetable> problem = problem(datasetId);
    if (problem.isEmpty()) {
      return Optional.empty();
    }
    int placed = 0;
    if (source != null) {
      Optional<TimetableRun> from = store.find(source);
      if (from.isEmpty()) {
        return Optional.empty();
      }
      if (from.get().status() != RunStatus.SOLVED) {
        throw new EditConflictException(
            "Повторно планиране е възможно само от успешно завършен разпис");
      }
      List<Assignment> places = read(store.solutionJson(source).orElse("[]"));
      UUID sourceDataset = from.get().datasetId();
      if (!sourceDataset.equals(datasetId)) {
        Optional<LessonMatches> matches = matches(sourceDataset, datasetId);
        if (matches.isEmpty()) {
          return Optional.empty();
        }
        places = Assignments.translate(places, matches.get());
      }
      placed = Assignments.startFrom(problem.get(), places);
    }
    int limit = timeLimitSeconds == null ? defaultTimeLimitSeconds : timeLimitSeconds;
    UUID id = UUID.randomUUID();
    int lessons = problem.get().getLessons().size();
    TimetableRun run =
        new TimetableRun(
            id,
            datasetId,
            RunStatus.SOLVING,
            OffsetDateTime.now(clock),
            null,
            limit,
            lessons,
            lessons - placed,
            null,
            null);
    if (source != null) {
      run = run.from(source);
    }
    store.create(run);
    live.put(id, problem.get());
    metrics.started(PlanningMetrics.Kind.TIMETABLE, id);
    boolean resolve = source != null;
    // The solver calls back on its own threads: they log and write the outbox event under the
    // number of the request that started the run (ticket #314).
    String number = RequestNumber.current();
    // ... and in the trace of that request (ticket #315); no span inside the solver loop.
    Context trace = Context.current();
    LOG.infof(
        "Timetable %s started for dataset %s: %d classes, limit %d s%s",
        id, datasetId, lessons, limit, resolve ? ", re-solve of " + source : "");
    solverManager
        .solveBuilder()
        .withProblemId(id)
        .withProblem(problem.get())
        .withBestSolutionEventConsumer(event -> live.put(id, event.solution()))
        .withFinalBestSolutionEventConsumer(event ->
            RequestNumber.within(
                number,
                () -> TraceParent.within(trace, () -> finish(id, event.solution(), resolve))))
        .withExceptionHandler((problemId, error) ->
            RequestNumber.within(number, () -> TraceParent.within(trace, () -> fail(id, error))))
        .withConfigOverride(
            new SolverConfigOverride().withTerminationSpentLimit(Duration.ofSeconds(limit)))
        .run();
    return Optional.of(run);
  }

  /**
   * How many weekly classes of a dataset a run started from this timetable would recognise (F2).
   *
   * @return the pairs and counts, or empty when the run or a dataset does not exist
   * @throws EditConflictException when the run is not solved, so no run can start from it
   */
  public Optional<LessonMatches> classMatches(UUID id, UUID datasetId) {
    Optional<TimetableRun> run = store.find(id);
    if (run.isEmpty()) {
      return Optional.empty();
    }
    Optional<LessonMatches> matches = matches(run.get().datasetId(), datasetId);
    if (matches.isPresent() && run.get().status() != RunStatus.SOLVED) {
      throw new EditConflictException("Занятията се разпознават само от успешно завършен разпис");
    }
    return matches;
  }

  /** The weekly classes both datasets have; empty when one of them does not exist. */
  private Optional<LessonMatches> matches(UUID older, UUID newer) {
    return datasets
        .load(older)
        .flatMap(before ->
            datasets
                .load(newer)
                .map(after -> LessonMatcher.match(before.lessons(), after.lessons())));
  }

  /**
   * Pins or unpins classes of a solved draft (F2): a re-solve from it never moves a pinned class.
   * The change is saved like a move by hand, so it needs the version the editor loaded.
   *
   * @return the run with its new version, or empty when the run or its dataset does not exist
   * @throws IllegalArgumentException for an unknown class, or pinning a class that is not placed
   * @throws EditConflictException when the run is not a solved draft or the version is not the
   *     stored one
   */
  public Optional<TimetableRun> pin(UUID id, List<String> lessonIds, boolean pinned, int version) {
    Optional<TimetableRun> found = store.find(id);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    TimetableRun run = found.get();
    if (run.status() != RunStatus.SOLVED) {
      throw EditConflictException.notADraft(run.status(), Publication.DRAFT);
    }
    if (version != run.version()) {
      throw EditConflictException.staleVersion(version, run.version());
    }
    Optional<Timetable> loaded = solution(id);
    if (loaded.isEmpty()) {
      return Optional.empty();
    }
    Timetable timetable = loaded.get();
    Pins.apply(timetable, lessonIds, pinned);
    String score = String.valueOf(solutionManager.update(timetable));
    if (store.savePins(id, version, score, write(timetable), unassigned(timetable)).isEmpty()) {
      return Optional.empty();
    }
    return find(id);
  }

  /**
   * Stops a run early; the best solution so far is kept. A run still waiting for a free solver is
   * cancelled by Timefold without a final best solution event, so it is finished here with its
   * input problem; otherwise it would stay solving forever.
   */
  public Optional<TimetableRun> stop(UUID id) {
    Optional<TimetableRun> run = store.find(id);
    if (run.isPresent() && run.get().status() == RunStatus.SOLVING) {
      boolean resolve = run.get().sourceTimetableId() != null;
      boolean waiting = solverManager.getSolverStatus(id) == SolverStatus.SOLVING_SCHEDULED;
      metrics.stopped(PlanningMetrics.Kind.TIMETABLE, id);
      solverManager.terminateEarly(id);
      if (waiting) {
        Optional.ofNullable(live.get(id)).ifPresent(best -> finish(id, best, resolve));
      }
    }
    return find(id);
  }

  /**
   * A run, with the live score while it is solving. An ended run shows only what is stored, also in
   * the moment between storing its end and dropping its live best solution.
   */
  public Optional<TimetableRun> find(UUID id) {
    return store.find(id).map(this::withLiveProgress);
  }

  /** Runs newest first; cancelled timetables are kept but only listed when asked for. */
  public List<TimetableRun> list(boolean includeCancelled) {
    return store.list().stream()
        .filter(run -> includeCancelled || !isCancelled(run))
        .map(this::withLiveProgress)
        .toList();
  }

  /** The timetable published last, of whatever dataset; drafts and cancelled ones never count. */
  public Optional<TimetableRun> newestPublished() {
    return store.list().stream()
        .filter(TimetableRun::isPublic)
        .max(Comparator.comparing(TimetableService::publishedAt));
  }

  private static OffsetDateTime publishedAt(TimetableRun run) {
    PublicationState state = run.publication();
    OffsetDateTime at = state == null ? null : state.publishedAt();
    return at == null ? OffsetDateTime.MIN : at;
  }

  /**
   * Publishes a solved draft for everyone; an older published timetable of the same dataset is
   * cancelled, recording who did it.
   *
   * @return the published run, or empty when it does not exist
   * @throws bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException when the run is not
   *     a solved draft
   */
  public Optional<TimetableRun> publish(UUID id) {
    return publish(id, Publication.UNKNOWN_USER);
  }

  /** {@link #publish(UUID)} by the named user. */
  public Optional<TimetableRun> publish(UUID id, String by) {
    return store.transition(id, Publication.Action.PUBLISH, by, now()).map(this::withLiveProgress);
  }

  /**
   * Withdraws a published timetable; it is kept but no longer listed by default.
   *
   * @return the cancelled run, or empty when it does not exist
   * @throws bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException when the run is not
   *     published
   */
  public Optional<TimetableRun> cancel(UUID id) {
    return cancel(id, Publication.UNKNOWN_USER);
  }

  /** {@link #cancel(UUID)} by the named user. */
  public Optional<TimetableRun> cancel(UUID id, String by) {
    return store.transition(id, Publication.Action.CANCEL, by, now()).map(this::withLiveProgress);
  }

  private static boolean isCancelled(TimetableRun run) {
    return run.publication() != null && run.publication().state() == Publication.CANCELLED;
  }

  private OffsetDateTime now() {
    return OffsetDateTime.now(clock);
  }

  /** The best solution of a run so far (while solving) or its stored solution. */
  public Optional<Timetable> solution(UUID id) {
    Timetable best = live.get(id);
    if (best != null) {
      return Optional.of(best);
    }
    Optional<TimetableRun> run = store.find(id);
    if (run.isEmpty()) {
      return Optional.empty();
    }
    Optional<Timetable> problem = problem(run.get().datasetId());
    if (problem.isEmpty()) {
      return Optional.empty();
    }
    store.solutionJson(id).ifPresent(json -> Assignments.apply(problem.get(), read(json)));
    solutionManager.update(problem.get());
    return problem;
  }

  /**
   * The best solution of a run so far (while solving) or its stored assignments, without
   * calculating the score: what the sheets need (ticket #423). Violations, moves and the editor use
   * {@link #solution(UUID)}. The live solution counts only while the stored run is solving: its end
   * is stored before the live solution is dropped, and the sheets of an ended run are kept.
   */
  public Optional<Timetable> assignments(UUID id) {
    Optional<TimetableRun> run = store.find(id);
    if (run.isEmpty()) {
      return Optional.empty();
    }
    Timetable best = live.get(id);
    if (best != null && run.get().status() == RunStatus.SOLVING) {
      return Optional.of(best);
    }
    Optional<Timetable> problem = problem(run.get().datasetId());
    problem.ifPresent(timetable ->
        store.solutionJson(id).ifPresent(json -> Assignments.apply(timetable, read(json))));
    return problem;
  }

  /** Whether the stored export files can show the saved classes and dates of a run (ADR 0009). */
  public boolean exportIsCurrent(UUID id) {
    return store.exportIsCurrent(id);
  }

  /** The constraints a run's solution breaks, hard ones first. */
  public Optional<List<ViolationSummary>> violations(UUID id) {
    return solution(id)
        .map(timetable ->
            PartTimeCapacity.explain(
                ViolationExplainer.explain(solutionManager.analyze(timetable)), timetable));
  }

  /**
   * Moves one class by hand and calculates the new score without solving (F2, F15). A preview only
   * calculates; otherwise the change is saved and the version raised.
   *
   * @return the result, or empty when the run or its dataset does not exist
   * @throws IllegalArgumentException for an unknown class, room or start time
   * @throws EditConflictException when the run is not solved, the version is not the stored one, or
   *     a save is asked for a timetable that is not a draft
   */
  public Optional<MoveResult> move(UUID id, Move move, boolean preview) {
    Optional<TimetableRun> found = store.find(id);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    TimetableRun run = found.get();
    if (run.status() != RunStatus.SOLVED) {
      throw EditConflictException.notADraft(run.status(), Publication.DRAFT);
    }
    if (move.version() != run.version()) {
      throw EditConflictException.staleVersion(move.version(), run.version());
    }
    Optional<Timetable> loaded = solution(id);
    if (loaded.isEmpty()) {
      return Optional.empty();
    }
    Timetable timetable = loaded.get();
    ScoreAnalysis<HardSoftScore> before = solutionManager.analyze(timetable);
    Moves.apply(timetable, move);
    ScoreAnalysis<HardSoftScore> after = solutionManager.analyze(timetable);
    int unassigned = unassigned(timetable);
    int version = run.version();
    if (!preview) {
      version =
          store
              .saveEdit(id, move.version(), after.score().toString(), write(timetable), unassigned)
              .orElseThrow();
    }
    return Optional.of(
        new MoveResult(
            before.score().toString(),
            after.score().toString(),
            after.score().isFeasible() && unassigned == 0,
            !preview,
            version,
            ViolationExplainer.changes(before, after),
            PartTimeCapacity.explain(ViolationExplainer.explain(after), timetable)));
  }

  /**
   * The rooms one weekly class may use, and which of them are free at a time (F2, F5, F15), read
   * from the stored assignments without calculating the score.
   *
   * @return the rooms, free ones first, or empty when the run or its dataset does not exist
   * @throws IllegalArgumentException for an unknown or part-time class, or a time it may not start
   * @throws EditConflictException when the run is not solved
   */
  public Optional<List<RoomChoice>> lessonRooms(UUID id, String lessonId, Timeslot slot) {
    Optional<TimetableRun> run = store.find(id);
    if (run.isPresent() && run.get().status() != RunStatus.SOLVED) {
      throw EditConflictException.notADraft(run.get().status(), Publication.DRAFT);
    }
    return assignments(id).map(timetable -> LessonRooms.at(timetable, lessonId, slot));
  }

  /**
   * The classes of a solved run that differ from another solved run (F2, F14). For a run of another
   * import the weekly classes are recognised by content and part-time ones are left out. Without
   * {@code against} the run is compared with its source (a re-solve), else with the published
   * timetable of its dataset; with neither, or against itself, the answer is empty.
   *
   * @return the comparison, or empty when the run, the other run or their dataset does not exist
   * @throws IllegalArgumentException when a run is not solved
   */
  public Optional<TimetableDiff> changes(UUID id, @Nullable UUID against) {
    Optional<TimetableRun> found = store.find(id);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    TimetableRun run = found.get();
    requireSolved(run);
    UUID otherId = against == null ? defaultAgainst(run) : against;
    if (otherId == null || otherId.equals(id)) {
      return Optional.of(TimetableDiff.none());
    }
    Optional<TimetableRun> other = store.find(otherId);
    if (other.isEmpty()) {
      return Optional.empty();
    }
    requireSolved(other.get());
    Optional<Timetable> older = solution(otherId);
    Optional<Timetable> newer = solution(id);
    if (older.isEmpty() || newer.isEmpty()) {
      return Optional.empty();
    }
    UUID otherDataset = other.get().datasetId();
    if (otherDataset.equals(run.datasetId())) {
      return Optional.of(TimetableChanges.compare(older.get(), newer.get(), otherId));
    }
    return matches(otherDataset, run.datasetId())
        .map(matches -> TimetableChanges.compare(older.get(), newer.get(), matches, otherId));
  }

  private @Nullable UUID defaultAgainst(TimetableRun run) {
    UUID source = run.sourceTimetableId();
    if (source != null && store.find(source).isPresent()) {
      return source;
    }
    return store.list().stream()
        .filter(other -> other.datasetId().equals(run.datasetId()))
        .filter(other -> !other.id().equals(run.id()))
        .filter(TimetableRun::isPublic)
        .map(TimetableRun::id)
        .findFirst()
        .orElse(null);
  }

  private static void requireSolved(TimetableRun run) {
    if (run.status() != RunStatus.SOLVED) {
      throw new IllegalArgumentException(
          "Сравняват се само завършени разписи; разписът " + run.id() + " е " + run.status());
    }
  }

  /** Classes that need a substitute because of dated absences (empty run: not found). */
  public Optional<List<Substitution>> substitutions(UUID id) {
    Optional<Timetable> solution = solution(id);
    Optional<ImportResult> dataset = dataset(id);
    if (solution.isEmpty() || dataset.isEmpty()) {
      return Optional.empty();
    }
    return Optional.of(
        Substitutions.find(solution.get(), dataset.get().absences(), settings.termStart()));
  }

  /** The course projects and other data of the dataset a run plans. */
  public Optional<ImportResult> dataset(UUID id) {
    return store.find(id).flatMap(run -> datasets.load(run.datasetId()));
  }

  private Optional<Timetable> problem(UUID datasetId) {
    return datasets
        .load(datasetId)
        .map(result -> {
          // Both are kept by teacher name (F6), so every import picks them up. First the lifted
          // commitments go, then the entered hours come: an impossible hour blocks in any case.
          Set<LiftedCommitment> lifted = commitments.all();
          Map<String, List<AvailabilitySlot>> entries = availability.all();
          Timetable timetable =
              ProblemBuilder.build(
                  AvailabilityStore.applyToSpecs(
                      LiftedCommitmentStore.applyToSpecs(result.lessons(), lifted), entries),
                  AvailabilityStore.applyToSpecs(
                      LiftedCommitmentStore.applyToSpecs(result.partTimeLessons(), lifted),
                      entries),
                  settings.partTimePeriod().withTermStart(settings.termStart()),
                  result.absences(),
                  AvailabilityStore.apply(
                      LiftedCommitmentStore.apply(result.teachers(), lifted), entries),
                  rooms.rooms(),
                  weights.overrides());
          timetable.setDailyHoursLimits(dailyHours.limits());
          timetable.setTeacherHoursLimit(dailyHours.teacherLimit());
          return timetable;
        });
  }

  private TimetableRun withLiveProgress(TimetableRun run) {
    Timetable best = live.get(run.id());
    if (best == null || run.status() != RunStatus.SOLVING) {
      return run;
    }
    HardSoftScore score = best.getScore();
    return run.withProgress(score == null ? null : score.toString(), unassigned(best));
  }

  /** Stores the end of a run once, even when the solver and {@link #stop} both report it. */
  synchronized void finish(UUID id, Timetable solution, boolean resolve) {
    if (!solving(id)) {
      return;
    }
    try {
      Integer moved = resolve ? Assignments.moved(solution) : null;
      String score = solution.getScore() == null ? null : solution.getScore().toString();
      store.finish(
          id,
          RunStatus.SOLVED,
          OffsetDateTime.now(clock),
          score,
          mapper.writeValueAsString(Assignments.of(solution)),
          null,
          moved,
          unassigned(solution));
      metrics.finished(PlanningMetrics.Kind.TIMETABLE, id, solution.getScore());
      LOG.infof("Timetable %s solved: %s, moved %s", id, score, moved);
    } catch (JsonProcessingException | RuntimeException e) {
      fail(id, e);
    } finally {
      live.remove(id);
    }
  }

  /** Stores the failure of a run once; a run that has already ended keeps its end. */
  synchronized void fail(UUID id, Throwable error) {
    if (!solving(id)) {
      return;
    }
    LOG.errorf(error, "Timetable %s failed", id);
    metrics.failed(PlanningMetrics.Kind.TIMETABLE, id);
    live.remove(id);
    int lessons = store.find(id).map(TimetableRun::lessonCount).orElse(0);
    store.finish(
        id,
        RunStatus.FAILED,
        OffsetDateTime.now(clock),
        null,
        null,
        String.valueOf(error.getMessage()),
        null,
        lessons);
  }

  private boolean solving(UUID id) {
    return store.find(id).map(run -> run.status() == RunStatus.SOLVING).orElse(false);
  }

  private String write(Timetable timetable) {
    try {
      return mapper.writeValueAsString(Assignments.of(timetable));
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }

  private List<Assignment> read(String json) {
    try {
      return mapper.readValue(json, ASSIGNMENTS);
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }

  static int unassigned(Timetable timetable) {
    return (int) timetable.getLessons().stream().filter(lesson -> !lesson.isAssigned()).count();
  }
}
