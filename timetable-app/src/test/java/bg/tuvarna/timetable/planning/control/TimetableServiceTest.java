package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.solver.SolverManager;
import ai.timefold.solver.core.config.solver.SolverConfig;
import ai.timefold.solver.core.config.solver.SolverManagerConfig;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.requests.entity.TraceParent;
import bg.tuvarna.timetable.settings.control.FixedSettings;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanContext;
import io.opentelemetry.api.trace.TraceFlags;
import io.opentelemetry.api.trace.TraceState;
import io.opentelemetry.context.Scope;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Consumer;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/** Runs of the solver without a database: datasets and runs are kept in memory. */
class TimetableServiceTest {

  private static final int CLASSES = 6;

  /**
   * How long a run may take beyond its time limit, or after it was stopped, to store its end; it
   * takes some 20 ms. A broken end must fail the test well before the time-out of a mutation test
   * (four seconds more than the test normally takes): a timed-out mutant restarts the test process,
   * about 15 s each, which made the mutation shard of this class the slowest (#196).
   */
  private static final Duration END = Duration.ofSeconds(2);

  private static final ImportResult SAMPLE = smallSample();
  private static final UUID DATASET = UUID.randomUUID();

  private final SolverManager<Timetable, UUID> solverManager =
      SolverManager.create(SolverConfig.createFromXmlResource("solverConfig.xml"));
  private final MemoryRuns store = new MemoryRuns();
  private final TimetableService service = serviceWith(solverManager);

  @AfterEach
  void close() {
    solverManager.close();
  }

  @Test
  void an_unknown_dataset_starts_no_run() {
    assertThat(service.start(UUID.randomUUID(), 1)).isEmpty();
    assertThat(store.runs).isEmpty();
  }

  @Test
  void a_run_solves_its_dataset_and_keeps_the_solution() {
    TimetableRun run = service.start(DATASET, 1).orElseThrow();

    assertThat(run.status()).isEqualTo(RunStatus.SOLVING);
    assertThat(run.datasetId()).isEqualTo(DATASET);
    assertThat(run.timeLimitSeconds()).isEqualTo(1);
    assertThat(run.lessonCount()).isEqualTo(CLASSES);
    assertThat(run.unassigned()).isEqualTo(CLASSES);
    assertThat(store.runs).containsKey(run.id());

    TimetableRun solved = awaitEnd(run.id(), Duration.ofSeconds(1).plus(END));

    assertThat(solved.status()).isEqualTo(RunStatus.SOLVED);
    assertThat(solved.finishedAt()).isNotNull();
    assertThat(solved.score()).isNotNull();
    assertThat(solved.error()).isNull();
    assertThat(solved.unassigned()).isZero();
    assertThat(store.solutions).containsKey(run.id());
    assertThat(service.list(false)).containsExactly(solved);

    Timetable solution = service.solution(run.id()).orElseThrow();
    assertThat(solution.getLessons()).hasSize(CLASSES).allMatch(lesson -> lesson.isAssigned());
    assertThat(TimetableService.unassigned(solution)).isZero();
    assertThat(solution.getScore()).hasToString(solved.score());
    assertThat(service.violations(run.id())).isPresent();
    assertThat(service.substitutions(run.id())).isPresent();
    assertThat(service.dataset(run.id())).contains(SAMPLE);
  }

  @Test
  void a_run_that_has_just_ended_shows_its_stored_end_and_not_its_live_progress() {
    List<TimetableRun> seen = new ArrayList<>();
    store.onFinish = id -> seen.add(service.find(id).orElseThrow());
    TimetableRun run = service.start(DATASET, 1).orElseThrow();

    TimetableRun ended = awaitEnd(run.id(), Duration.ofSeconds(1).plus(END));

    assertThat(seen).containsExactly(store.runs.get(run.id()));
    assertThat(ended).isEqualTo(store.runs.get(run.id()));
    assertThat(service.list(false)).containsExactly(ended);
  }

  @Test
  void a_run_ends_in_the_trace_of_the_request_that_started_it() {
    List<@Nullable String> seen = new ArrayList<>();
    store.onFinish = id -> seen.add(TraceParent.current());
    SpanContext request =
        SpanContext.create(
            "4bf92f3577b34da6a3ce929d0e0e4736",
            "00f067aa0ba902b7",
            TraceFlags.getSampled(),
            TraceState.getDefault());
    TimetableRun run;
    try (Scope ignored = Span.wrap(request).makeCurrent()) {
      run = service.start(DATASET, 1).orElseThrow();
    }

    awaitEnd(run.id(), Duration.ofSeconds(1).plus(END));

    assertThat(seen).containsExactly("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
  }

  @Test
  void a_run_without_a_time_limit_takes_the_default_and_can_be_stopped() {
    TimetableRun run = service.start(DATASET, null).orElseThrow();

    assertThat(run.timeLimitSeconds()).isEqualTo(30);
    TimetableRun live = service.find(run.id()).orElseThrow();
    assertThat(live.status()).isEqualTo(RunStatus.SOLVING);
    assertThat(live.unassigned()).isBetween(0, CLASSES);
    assertThat(service.solution(run.id())).isPresent();

    service.stop(run.id());

    assertThat(awaitEnd(run.id(), END).status()).isEqualTo(RunStatus.SOLVED);
  }

  @Test
  void a_run_stopped_before_its_solver_starts_still_ends() {
    try (SolverManager<Timetable, UUID> oneSolver =
        SolverManager.create(
            SolverConfig.createFromXmlResource("solverConfig.xml"),
            new SolverManagerConfig().withParallelSolverCount("1"))) {
      TimetableService queued = serviceWith(oneSolver);
      TimetableRun busy = queued.start(DATASET, 30).orElseThrow();
      TimetableRun waiting = queued.start(DATASET, 30).orElseThrow();

      queued.stop(waiting.id());

      TimetableRun ended = store.runs.get(waiting.id());
      assertThat(ended.status()).isEqualTo(RunStatus.SOLVED);
      assertThat(ended.finishedAt()).isNotNull();
      assertThat(ended.unassigned()).isEqualTo(CLASSES);
      assertThat(store.solutions).containsKey(waiting.id());
      queued.stop(busy.id());
    }
  }

  @Test
  void the_end_of_a_run_counts_the_classes_without_a_place() {
    TimetableRun run = stored(RunStatus.SOLVING);
    Timetable problem = service.solution(run.id()).orElseThrow();
    Lesson placed = problem.getLessons().getFirst();
    placed.setTimeslot(placed.getCandidateTimeslots().getFirst());
    placed.setRoom(placed.getCandidateRooms().getFirst());

    service.finish(run.id(), problem, false);

    assertThat(store.runs.get(run.id()).status()).isEqualTo(RunStatus.SOLVED);
    assertThat(store.runs.get(run.id()).unassigned()).isEqualTo(CLASSES - 1);
  }

  @Test
  void a_finished_run_is_not_stopped_again() {
    TimetableRun run = stored(RunStatus.SOLVED);

    assertThat(service.stop(run.id())).contains(run);
    assertThat(service.stop(UUID.randomUUID())).isEmpty();
  }

  @Test
  void a_run_that_has_ended_keeps_its_end_when_reported_again() {
    TimetableRun solved = stored(RunStatus.SOLVED);
    Timetable problem = service.solution(solved.id()).orElseThrow();

    service.finish(solved.id(), problem, false);
    service.fail(solved.id(), new IllegalStateException("late"));

    assertThat(store.runs.get(solved.id())).isEqualTo(solved);
    assertThat(store.solutions).doesNotContainKey(solved.id());
  }

  @Test
  void the_end_of_an_unknown_run_is_not_stored() {
    UUID unknown = UUID.randomUUID();
    Timetable problem = service.solution(stored(RunStatus.FAILED).id()).orElseThrow();

    service.finish(unknown, problem, false);
    service.fail(unknown, new IllegalStateException("late"));

    assertThat(store.runs).doesNotContainKey(unknown);
    assertThat(store.solutions).isEmpty();
  }

  @Test
  void a_failure_of_a_solving_run_is_stored() {
    TimetableRun solving = stored(RunStatus.SOLVING);

    service.fail(solving.id(), new IllegalStateException("boom"));

    TimetableRun failed = store.runs.get(solving.id());
    assertThat(failed.status()).isEqualTo(RunStatus.FAILED);
    assertThat(failed.error()).isEqualTo("boom");
    assertThat(failed.finishedAt()).isNotNull();
    assertThat(failed.unassigned()).isEqualTo(CLASSES);
  }

  @Test
  void an_unknown_run_has_no_solution_nor_violations() {
    UUID unknown = UUID.randomUUID();

    assertThat(service.find(unknown)).isEmpty();
    assertThat(service.solution(unknown)).isEmpty();
    assertThat(service.violations(unknown)).isEmpty();
    assertThat(service.substitutions(unknown)).isEmpty();
    assertThat(service.dataset(unknown)).isEmpty();
  }

  @Test
  void a_run_whose_dataset_is_gone_has_no_solution() {
    TimetableRun orphan =
        new TimetableRun(
            UUID.randomUUID(),
            UUID.randomUUID(),
            RunStatus.SOLVED,
            now(),
            now(),
            1,
            1,
            0,
            null,
            null);
    store.create(orphan);

    assertThat(service.solution(orphan.id())).isEmpty();
    assertThat(service.substitutions(orphan.id())).isEmpty();
  }

  @Test
  void the_entered_availability_is_applied_by_teacher_name_to_every_import() {
    String name = SAMPLE.lessons().getFirst().teacher().name();
    var slots =
        List.of(
            new bg.tuvarna.timetable.planning.entity.AvailabilitySlot(
                java.time.DayOfWeek.MONDAY,
                1,
                bg.tuvarna.timetable.planning.entity.Availability.UNAVAILABLE),
            new bg.tuvarna.timetable.planning.entity.AvailabilitySlot(
                java.time.DayOfWeek.MONDAY,
                2,
                bg.tuvarna.timetable.planning.entity.Availability.PREFERRED));
    TimetableService withEntries =
        new TimetableService(
            solverManager,
            new OneDataset(),
            FixedRooms.of(Fixtures.rooms()),
            ConstraintWeights.defaults(),
            store,
            Fixtures.mapper(),
            FixedSettings.startingOn(LocalDate.of(2026, 9, 14)),
            DailyHours.of(DailyHoursLimits.DEFAULT),
            FixedAvailability.of(Map.of(name, slots)),
            PlanningMetrics.unregistered(),
            30);
    TimetableRun run = stored(RunStatus.FAILED);

    Timetable problem = withEntries.solution(run.id()).orElseThrow();

    // The dataset itself is untouched; the entries are kept by name, outside of it.
    assertThat(SAMPLE.lessons().getFirst().teacher().wishes()).isEmpty();
    var lessons =
        problem.getLessons().stream().filter(l -> l.getTeacher().name().equals(name)).toList();
    assertThat(lessons)
        .isNotEmpty()
        .allSatisfy(l -> {
          assertThat(l.getTeacher().isBlocked(java.time.DayOfWeek.MONDAY, 1, 1)).isTrue();
          assertThat(l.getTeacher().wishes()).hasSize(1);
        });
    assertThat(problem.getTeachers().stream().filter(t -> t.name().equals(name)))
        .allSatisfy(t -> assertThat(t.wishes()).hasSize(1));
    // Teachers without entries are planned as before.
    assertThat(
            service.solution(run.id()).orElseThrow().getLessons().stream()
                .filter(l -> l.getTeacher().name().equals(name)))
        .allSatisfy(l -> assertThat(l.getTeacher().wishes()).isEmpty());
  }

  @Test
  void the_dated_absences_of_the_import_reach_the_problem() {
    Timetable problem = service.solution(stored(RunStatus.FAILED).id()).orElseThrow();

    assertThat(SAMPLE.absences()).isNotEmpty();
    assertThat(problem.getTeachers().stream().flatMap(t -> t.absences().stream()))
        .containsExactlyInAnyOrderElementsOf(SAMPLE.absences());
  }

  @Test
  void the_assignments_without_a_score_give_the_same_sheets_as_the_solution() {
    TimetableRun run = service.start(DATASET, 1).orElseThrow();
    awaitEnd(run.id(), Duration.ofSeconds(1).plus(END));

    Timetable assigned = service.assignments(run.id()).orElseThrow();
    Timetable solved = service.solution(run.id()).orElseThrow();

    assertThat(assigned.getScore()).as("no score calculation").isNull();
    assertThat(solved.getScore()).isNotNull();
    assertThat(assigned.getLessons()).allMatch(lesson -> lesson.isAssigned());
    assertThat(SheetCache.of(assigned, SAMPLE)).isEqualTo(SheetCache.of(solved, SAMPLE));
    assertThat(service.assignments(UUID.randomUUID())).isEmpty();
  }

  @Test
  void the_assignments_of_a_run_that_has_just_ended_are_the_stored_ones() {
    // The end is stored before the live best solution is dropped; in between, the sheets must
    // already be built from the stored assignments, as they will be from then on.
    List<Timetable> seen = new ArrayList<>();
    store.onFinish = id -> seen.add(service.assignments(id).orElseThrow());
    TimetableRun run = service.start(DATASET, 1).orElseThrow();

    awaitEnd(run.id(), Duration.ofSeconds(1).plus(END));

    assertThat(seen)
        .singleElement()
        .satisfies(assigned -> {
          assertThat(assigned.getScore()).as("built from the stored assignments").isNull();
          assertThat(assigned.getLessons()).allMatch(lesson -> lesson.isAssigned());
        });
  }

  @Test
  void the_assignments_of_a_solving_run_are_its_live_best_solution() {
    TimetableRun run = service.start(DATASET, null).orElseThrow();

    // Not built from the stored assignments: a run that is solving has none yet.
    assertThat(store.solutions).doesNotContainKey(run.id());
    assertThat(service.assignments(run.id()).orElseThrow().getLessons()).hasSize(CLASSES);

    service.stop(run.id());
    awaitEnd(run.id(), END);
  }

  @Test
  void a_stored_run_without_a_solution_is_the_unsolved_problem() {
    TimetableRun run = stored(RunStatus.FAILED);

    Timetable problem = service.solution(run.id()).orElseThrow();

    assertThat(TimetableService.unassigned(problem)).isEqualTo(CLASSES);
  }

  @Test
  void runs_left_solving_by_a_restart_are_failed_on_start() {
    TimetableRun left = stored(RunStatus.SOLVING);

    service.onStart(null);

    assertThat(store.find(left.id()).orElseThrow().status()).isEqualTo(RunStatus.FAILED);
    assertThat(store.find(left.id()).orElseThrow().error()).isEqualTo("Прекъснато от рестарт");
  }

  private TimetableService serviceWith(SolverManager<Timetable, UUID> solvers) {
    return new TimetableService(
        solvers,
        new OneDataset(),
        FixedRooms.of(Fixtures.rooms()),
        ConstraintWeights.defaults(),
        store,
        Fixtures.mapper(),
        FixedSettings.startingOn(LocalDate.of(2026, 9, 14)),
        DailyHours.of(DailyHoursLimits.DEFAULT),
        FixedAvailability.none(),
        PlanningMetrics.unregistered(),
        30);
  }

  private TimetableRun stored(RunStatus status) {
    TimetableRun run =
        new TimetableRun(
            UUID.randomUUID(), DATASET, status, now(), null, 1, CLASSES, CLASSES, null, null);
    store.create(run);
    return run;
  }

  private TimetableRun awaitEnd(UUID id, Duration within) {
    long deadline = System.nanoTime() + within.toNanos();
    while (System.nanoTime() < deadline) {
      TimetableRun run = service.find(id).orElseThrow();
      if (run.status() != RunStatus.SOLVING) {
        return run;
      }
      try {
        Thread.sleep(20);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw new IllegalStateException(e);
      }
    }
    throw new AssertionError("run " + id + " did not end");
  }

  private static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.UTC);
  }

  private static ImportResult smallSample() {
    ImportResult full =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    return new ImportResult(
        full.lessons().subList(0, CLASSES),
        full.teachers(),
        full.courseProjects(),
        full.counts(),
        full.warnings(),
        full.specialties(),
        full.absences());
  }

  /** Only the sample dataset exists. */
  private static final class OneDataset extends DatasetService {
    OneDataset() {
      super(null, null, null, null, null, null);
    }

    @Override
    public Optional<ImportResult> load(UUID id) {
      return DATASET.equals(id) ? Optional.of(SAMPLE) : Optional.empty();
    }
  }

  /** Runs and solutions in memory, newest first. */
  private static final class MemoryRuns extends TimetableStore {
    final Map<UUID, TimetableRun> runs = new LinkedHashMap<>();
    final Map<UUID, String> solutions = new LinkedHashMap<>();
    Consumer<UUID> onFinish = id -> {};

    MemoryRuns() {
      super(null, null);
    }

    @Override
    public synchronized void create(TimetableRun run) {
      runs.put(run.id(), run);
    }

    @Override
    public synchronized void finish(
        UUID id,
        RunStatus status,
        OffsetDateTime finishedAt,
        @Nullable String score,
        @Nullable String solutionJson,
        @Nullable String error,
        @Nullable Integer moved,
        int unassigned) {
      TimetableRun run = runs.get(id);
      if (run == null) {
        return;
      }
      runs.put(
          id,
          new TimetableRun(
              id,
              run.datasetId(),
              status,
              run.createdAt(),
              finishedAt,
              run.timeLimitSeconds(),
              run.lessonCount(),
              unassigned,
              score,
              error,
              run.publication(),
              run.version(),
              run.sourceTimetableId(),
              moved));
      if (solutionJson != null) {
        solutions.put(id, solutionJson);
      }
      onFinish.accept(id);
    }

    @Override
    public synchronized int failUnfinished(OffsetDateTime now, String reason) {
      List<UUID> solving = new ArrayList<>();
      runs.forEach((id, run) -> {
        if (run.status() == RunStatus.SOLVING) {
          solving.add(id);
        }
      });
      solving.forEach(id ->
          finish(id, RunStatus.FAILED, now, null, null, reason, null, runs.get(id).lessonCount()));
      return solving.size();
    }

    @Override
    public synchronized Optional<TimetableRun> find(UUID id) {
      return Optional.ofNullable(runs.get(id));
    }

    @Override
    public synchronized List<TimetableRun> list() {
      return List.copyOf(runs.values()).reversed();
    }

    @Override
    public synchronized Optional<String> solutionJson(UUID id) {
      return Optional.ofNullable(solutions.get(id));
    }
  }
}
