package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolverManager;
import ai.timefold.solver.core.config.solver.SolverConfig;
import ai.timefold.solver.core.config.solver.SolverManagerConfig;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.Availability;
import bg.tuvarna.timetable.planning.entity.AvailabilitySlot;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LiftedCommitment;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TeacherHoursLimit;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import bg.tuvarna.timetable.requests.entity.TraceParent;
import bg.tuvarna.timetable.settings.control.FixedSettings;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanContext;
import io.opentelemetry.api.trace.TraceFlags;
import io.opentelemetry.api.trace.TraceState;
import io.opentelemetry.context.Scope;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/** Runs of the solver without a database: datasets and runs are kept in memory. */
class TimetableServiceTest {

  private static final int CLASSES = 6;

  /** The 3-hour blocks of the part-time period of {@link FixedSettings}. */
  private static final int BLOCKS = 34;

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
  void the_newest_published_timetable_is_the_one_published_last_not_the_one_created_last() {
    assertThat(service.newestPublished()).isEmpty();
    OffsetDateTime at = OffsetDateTime.parse("2026-09-01T09:00:00Z");
    TimetableRun lastPublished = withPublication(PublicationState.draft().publish("m", at));
    withPublication(PublicationState.draft().publish("m", at.minusDays(1)));
    withPublication(PublicationState.draft());
    withPublication(
        PublicationState.draft().publish("m", at.plusDays(1)).cancel("m", at.plusDays(2)));
    stored(RunStatus.SOLVING);

    assertThat(service.newestPublished()).contains(lastPublished);
  }

  private TimetableRun withPublication(PublicationState state) {
    TimetableRun run =
        new TimetableRun(
            UUID.randomUUID(),
            UUID.randomUUID(),
            RunStatus.SOLVED,
            now(),
            now(),
            1,
            1,
            0,
            "0hard/0soft",
            null,
            state);
    store.create(run);
    return run;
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
            new OneDataset(DATASET, SAMPLE),
            FixedRooms.of(Fixtures.rooms()),
            ConstraintWeights.defaults(),
            store,
            Fixtures.mapper(),
            FixedSettings.startingOn(LocalDate.of(2026, 9, 14)),
            DailyHours.of(DailyHoursLimits.DEFAULT),
            FixedAvailability.of(Map.of(name, slots)),
            FixedCommitments.none(),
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

  @Test
  void the_levels_and_weights_of_the_office_reach_the_problem() {
    Office office = new Office();
    office.weights =
        new ConstraintWeights(
            Map.of(
                Rule.STUDENT_GAPS.id(), new ConstraintWeights.Setting(Rule.Level.HARD, 7),
                Rule.ROOM_REQUEST.id(), new ConstraintWeights.Setting(Rule.Level.SOFT, 4),
                Rule.SPORT_LAST.id(), new ConstraintWeights.Setting(Rule.Level.OFF, 1)));

    var overrides = office.problem().getConstraintWeightOverrides();

    Map<String, HardSoftScore> expected = new HashMap<>();
    for (Rule rule : Rule.values()) {
      expected.put(
          rule.id(),
          rule.defaultLevel() == Rule.Level.HARD ? HardSoftScore.ONE_HARD : HardSoftScore.ONE_SOFT);
    }
    expected.put(Rule.STUDENT_GAPS.id(), HardSoftScore.ofHard(7));
    expected.put(Rule.ROOM_REQUEST.id(), HardSoftScore.ofSoft(4));
    expected.put(Rule.SPORT_LAST.id(), HardSoftScore.ZERO);
    assertThat(overrides.getKnownConstraintNames())
        .containsExactlyInAnyOrderElementsOf(expected.keySet());
    assertThat(expected)
        .allSatisfy(
            (id, weight) -> assertThat(overrides.getConstraintWeight(id)).as(id).isEqualTo(weight));
  }

  @Test
  void the_daily_hours_of_each_programme_reach_the_problem() {
    DailyHoursLimits limits =
        new DailyHoursLimits(5, List.of(new DailyHoursLimits.Limit("Корабоводене", 2, 9)));
    Office office = new Office();
    office.dailyHours = limits;

    assertThat(office.problem().getDailyHoursLimits()).containsExactly(limits);
  }

  @Test
  void the_daily_limit_of_the_teachers_reaches_the_problem() {
    Office office = new Office();
    assertThat(office.problem().getTeacherHoursLimits()).containsExactly(TeacherHoursLimit.DEFAULT);

    office.teacherLimit = new TeacherHoursLimit(6);
    assertThat(office.problem().getTeacherHoursLimits()).containsExactly(new TeacherHoursLimit(6));
  }

  @Test
  void the_entered_availability_reaches_the_teachers_of_part_time_classes() {
    BlockedTime council =
        new BlockedTime(DayOfWeek.TUESDAY, LocalTime.of(14, 0), LocalTime.of(16, 0), "Съвет");
    Teacher entered = new Teacher("e", "Въведен Преподавател", "СИТ", List.of(council));
    Teacher imported = new Teacher("i", "Друг Преподавател", "СИТ", List.of(council));
    AvailabilitySlot impossible =
        new AvailabilitySlot(DayOfWeek.MONDAY, 2, Availability.UNAVAILABLE);
    Office office = new Office();
    office.dataset =
        partTimeOnly(
            List.of(
                lesson().teacher(entered).hours(3).spec(),
                lesson().teacher(imported).hours(3).spec()));
    office.availability = FixedAvailability.of(Map.of(entered.name(), List.of(impossible)));

    List<Lesson> lessons = office.problem().getLessons();

    assertThat(lessons)
        .extracting(l -> l.getTeacher().name(), l -> l.getTeacher().blocked())
        .containsExactly(
            tuple(entered.name(), List.of(council, impossible.asBlockedTime())),
            tuple(imported.name(), List.of(council)));
  }

  @Test
  void a_lifted_commitment_does_not_block_weekly_and_part_time_classes() {
    LocalTime two = LocalTime.of(14, 0);
    LocalTime four = LocalTime.of(16, 0);
    BlockedTime work = new BlockedTime(DayOfWeek.TUESDAY, two, four, "ДРУГА ЗАЕТОСТ (ДЗ)");
    BlockedTime council = new BlockedTime(DayOfWeek.TUESDAY, two, four, "Съвет");
    BlockedTime overlapping =
        new BlockedTime(DayOfWeek.TUESDAY, two, four.plusHours(1), work.reason());
    Teacher teacher =
        new Teacher("e", "Зает Преподавател", "СИТ", List.of(work, council, overlapping));
    Office office = new Office();
    office.dataset =
        new ImportResult(
            List.of(lesson().teacher(teacher).spec()),
            List.of(teacher),
            List.of(),
            SAMPLE.counts(),
            List.of(),
            List.of(),
            List.of(),
            List.of(lesson().teacher(teacher).hours(3).spec()));
    assertThat(blocks(office.problem()))
        .hasSize(3)
        .containsOnly(List.of(work, council, overlapping));

    office.commitments =
        FixedCommitments.of(
            Set.of(new LiftedCommitment(teacher.name(), DayOfWeek.TUESDAY, two, four)));

    // Nobody painted hours; a council at the same hours and an overlapping entry still block.
    assertThat(blocks(office.problem())).hasSize(3).containsOnly(List.of(council, overlapping));

    AvailabilitySlot impossible =
        new AvailabilitySlot(DayOfWeek.TUESDAY, 8, Availability.UNAVAILABLE);
    office.availability = FixedAvailability.of(Map.of(teacher.name(), List.of(impossible)));

    assertThat(blocks(office.problem()))
        .hasSize(3)
        .containsOnly(List.of(council, overlapping, impossible.asBlockedTime()));
  }

  /** The blocks of the teacher of every class, then of every teacher. */
  private static List<List<BlockedTime>> blocks(Timetable problem) {
    return Stream.concat(
            problem.getLessons().stream().map(Lesson::getTeacher), problem.getTeachers().stream())
        .map(Teacher::blocked)
        .toList();
  }

  @Test
  void the_dates_of_part_time_classes_follow_the_term_start() {
    LocalDate termStart = LocalDate.of(2026, 9, 16);
    Office office = new Office();
    office.dataset = partTimeOnly(sessions(1));
    office.termStart = termStart;

    Timetable problem = office.problem();

    Lesson session = problem.getLessons().getFirst();
    List<LocalDate> inTerm = new ArrayList<>();
    for (Timeslot slot : session.getCandidateTimeslots()) {
      session.setTimeslot(slot);
      if (session.inTerm()) {
        inTerm.add(slot.date());
      }
    }
    // The period ends on 19.09.2026; the dates before the term meet no weekly class.
    assertThat(inTerm.stream().distinct())
        .containsExactly(
            termStart, termStart.plusDays(1), termStart.plusDays(2), termStart.plusDays(3));
    assertThat(problem.getPartTimePeriods())
        .singleElement()
        .satisfies(period -> assertThat(period.termStart()).isEqualTo(termStart));
  }

  @Test
  void the_violations_name_the_shortage_of_blocks_of_a_part_time_teacher() {
    assertThat(teacherConflictWith(BLOCKS + 1).causes())
        .containsExactly(
            "ДОЦ ПЪРВИ ПРЕПОДАВАТЕЛ: 35 задочни занятия, а свободните 3-часови блока в периода са 34");
  }

  @Test
  void a_teacher_conflict_without_a_shortage_of_blocks_has_no_causes() {
    assertThat(teacherConflictWith(BLOCKS).causes()).isEmpty();
  }

  /**
   * The teacher conflict of a solved run with this many part-time classes of one teacher, the last
   * of them in the block of the first.
   */
  private ViolationSummary teacherConflictWith(int sessions) {
    Office office = new Office();
    office.dataset = partTimeOnly(sessions(sessions));
    TimetableService planned = office.service(solverManager);
    TimetableRun run = stored(RunStatus.SOLVING);
    Timetable timetable = planned.solution(run.id()).orElseThrow();
    List<Lesson> lessons = timetable.getLessons();
    for (int i = 0; i < sessions; i++) {
      Lesson session = lessons.get(i);
      assertThat(session.getCandidateTimeslots()).hasSize(BLOCKS);
      session.setTimeslot(session.getCandidateTimeslots().get(i % (sessions - 1)));
      session.setRoom(session.getCandidateRooms().getFirst());
    }
    planned.finish(run.id(), timetable, false);

    return planned.violations(run.id()).orElseThrow().stream()
        .filter(violation -> violation.rule() == Rule.TEACHER_CONFLICT)
        .findFirst()
        .orElseThrow();
  }

  /** Part-time classes of one teacher, each as long as a block. */
  private static List<LessonSpec> sessions(int count) {
    return IntStream.range(0, count).mapToObj(i -> lesson().hours(3).spec()).toList();
  }

  /** An import with these part-time classes and nothing else. */
  private static ImportResult partTimeOnly(List<LessonSpec> partTime) {
    return new ImportResult(
        List.of(),
        List.of(),
        List.of(),
        SAMPLE.counts(),
        List.of(),
        List.of(),
        List.of(),
        partTime);
  }

  private TimetableService serviceWith(SolverManager<Timetable, UUID> solvers) {
    return new Office().service(solvers);
  }

  /** What the planning office entered; a test changes only the setting it is about. */
  private final class Office {
    ImportResult dataset = SAMPLE;
    ConstraintWeights weights = ConstraintWeights.defaults();
    LocalDate termStart = LocalDate.of(2026, 9, 14);
    DailyHoursLimits dailyHours = DailyHoursLimits.DEFAULT;
    TeacherHoursLimit teacherLimit = TeacherHoursLimit.DEFAULT;
    AvailabilityStore availability = FixedAvailability.none();
    LiftedCommitmentStore commitments = FixedCommitments.none();

    TimetableService service(SolverManager<Timetable, UUID> solvers) {
      return new TimetableService(
          solvers,
          new OneDataset(DATASET, dataset),
          FixedRooms.of(Fixtures.rooms()),
          weights,
          store,
          Fixtures.mapper(),
          FixedSettings.startingOn(termStart),
          DailyHours.of(dailyHours, teacherLimit),
          availability,
          commitments,
          PlanningMetrics.unregistered(),
          30);
    }

    /** The unsolved timetable the service builds: that of a stored run without a solution. */
    Timetable problem() {
      return service(solverManager).solution(stored(RunStatus.FAILED).id()).orElseThrow();
    }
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
}
