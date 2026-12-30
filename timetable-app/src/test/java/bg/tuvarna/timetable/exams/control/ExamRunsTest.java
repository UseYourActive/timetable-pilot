package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.solver.SolverManager;
import ai.timefold.solver.core.config.solver.SolverManagerConfig;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamPlacement;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSessionInfo;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.RunNotSolvedException;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.exams.entity.UncheckedExaminer;
import bg.tuvarna.timetable.exams.entity.WeeklyCheck;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.control.FixedRooms;
import bg.tuvarna.timetable.planning.control.LessonMother;
import bg.tuvarna.timetable.planning.control.PlanningMetrics;
import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

/** Exam runs without a database: sessions, runs and placements are kept in memory. */
class ExamRunsTest {

  private static final int EXAMS = ExamSolveFixtures.synthetic().exams().size();

  /** Exams without an agreed place: all but one of the sample. */
  private static final int UNPLACED = EXAMS - 1;

  private final SolverManager<ExamSchedule, UUID> solverManager =
      SolverManager.create(ExamSolving.factory(Duration.ofSeconds(60)));
  private final MemoryExams store = new MemoryExams();
  private final OneTimetable weekly = new OneTimetable();
  private final ExamScheduleService service = serviceWith(solverManager);

  @AfterEach
  void close() {
    solverManager.close();
  }

  @Test
  void an_imported_session_is_named_after_its_settings_unless_a_name_is_given() {
    ExamSessionInfo unnamed = service.importSession(ExamSolveFixtures.synthetic(), null);
    ExamSessionInfo blank = service.importSession(ExamSolveFixtures.synthetic(), "  ");
    ExamSessionInfo named = service.importSession(ExamSolveFixtures.synthetic(), "  Зимна  ");

    String settings = "Редовна сесия, редовно обучение, 25.01.2027 г.–12.02.2027 г.";
    assertThat(unnamed.name()).isEqualTo(settings);
    assertThat(blank.name()).isEqualTo(settings);
    assertThat(named.name()).isEqualTo("Зимна");
    assertThat(named.exams()).isEqualTo(EXAMS);
    assertThat(named.kind()).hasToString("REGULAR");
    assertThat(named.studyForm()).hasToString("FULL_TIME");
    assertThat(named.firstDay()).isEqualTo(LocalDate.of(2027, 1, 25));
    assertThat(named.lastDay()).isEqualTo(LocalDate.of(2027, 2, 12));
    assertThat(named.importedAt()).isNotNull();
    assertThat(service.sessions()).containsExactly(named, blank, unnamed);
  }

  @Test
  void a_part_time_resit_session_without_a_name_is_called_so_in_bulgarian() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    ExamSessionInput.Session s = input.session();
    ExamSessionInput resit =
        new ExamSessionInput(
            input.synthetic(),
            new ExamSessionInput.Session(
                ExamKind.RESIT,
                StudyForm.PART_TIME,
                s.academicYear(),
                s.semester(),
                s.firstDay(),
                s.lastDay(),
                s.weekdays(),
                s.startTimes(),
                s.minDaysBetween()),
            input.nonExamDays(),
            input.exams());

    assertThat(service.importSession(resit, null).name())
        .isEqualTo("Поправителна сесия, задочно обучение, 25.01.2027 г.–12.02.2027 г.");
  }

  @Test
  void the_document_of_a_session_is_read_once_for_twenty_schedules() {
    ExamSessionInfo session = service.importSession(ExamSolveFixtures.synthetic(), "Зимна");
    ExamSessionInfo other = service.importSession(ExamSolveFixtures.synthetic(), "Друга");
    for (int i = 0; i < 20; i++) {
      store.create(ExamRun.started(UUID.randomUUID(), session.id(), now(), 60, EXAMS));
    }

    assertThat(service.sessionsOf(service.list(true)))
        .containsExactly(Map.entry(session.id(), session));
    assertThat(store.documentsRead).containsExactly(session.id()).doesNotContain(other.id());
    assertThat(service.sessionsOf(List.of())).isEmpty();
  }

  @Test
  void a_session_that_ends_before_it_starts_is_refused() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    ExamSessionInput.Session s = input.session();
    ExamSessionInput backwards = withSession(input, s.lastDay(), s.firstDay(), s.weekdays());

    assertThatThrownBy(() -> service.importSession(backwards, "x"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("lastDay");
    assertThat(store.sessions).isEmpty();
  }

  @Test
  void a_session_of_a_single_day_ends_on_the_day_it_starts() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    LocalDate agreed = LocalDate.of(2027, 1, 27);

    assertThat(service.importSession(withSession(input, agreed, agreed, null), "x").lastDay())
        .isEqualTo(agreed);
  }

  @Test
  void a_session_without_exam_days_is_refused() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    LocalDate saturday = LocalDate.of(2027, 1, 30);
    ExamSessionInput weekend =
        withSession(input, saturday, saturday, List.of(java.time.DayOfWeek.MONDAY));

    assertThatThrownBy(() -> service.importSession(weekend, "x"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(store.sessions).isEmpty();
  }

  @Test
  void a_session_with_a_name_that_leads_nowhere_is_refused_and_not_stored() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    ExamSessionInput.ExamInput first = input.exams().get(0);
    List<ExamSessionInput.ExamInput> exams = new ArrayList<>(input.exams());
    exams.set(
        0,
        new ExamSessionInput.ExamInput(
            first.id(),
            first.discipline(),
            first.groups(),
            first.examiners(),
            first.students(),
            first.form(),
            first.durationHours(),
            first.roomType(),
            first.rooms(),
            first.sitting(),
            first.fixed(),
            first.kind(),
            "no-such-exam"));
    ExamSessionInput wrong =
        new ExamSessionInput(
            input.synthetic(),
            input.session(),
            input.nonExamDays(),
            exams,
            input.teacherPreferences());

    assertThatThrownBy(() -> service.importSession(wrong, "x"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContainingAll(first.id(), "resitOf", "no-such-exam");
    assertThat(store.sessions).isEmpty();
  }

  @Test
  void the_official_sessions_are_accepted() {
    var official = ExamSolveFixtures.official();

    service.importSession(OfficialExams.fullTimeRegular(official), "regular");
    service.importSession(OfficialExams.fullTimeResit(official), "resit");
    service.importSession(OfficialExams.partTime(official), "part-time");

    assertThat(service.sessions())
        .extracting(ExamSessionInfo::name)
        .containsExactly("part-time", "resit", "regular");
  }

  @Test
  void an_unknown_session_starts_no_run() {
    assertThat(service.start(UUID.randomUUID(), 1)).isEmpty();
    assertThat(store.runs).isEmpty();
  }

  @Test
  void a_run_solves_its_session_and_keeps_its_placements() {
    UUID session = session();

    ExamRun run = service.start(session, 1).orElseThrow();

    assertThat(run.status()).isEqualTo(RunStatus.SOLVING);
    assertThat(run.sessionId()).isEqualTo(session);
    assertThat(run.timeLimitSeconds()).isEqualTo(1);
    assertThat(run.examCount()).isEqualTo(EXAMS);
    assertThat(run.unassigned()).isEqualTo(UNPLACED);
    assertThat(store.runs).containsKey(run.id());

    ExamRun solved = awaitEnd(run.id());

    assertThat(solved.status()).isEqualTo(RunStatus.SOLVED);
    assertThat(solved.finishedAt()).isNotNull();
    assertThat(solved.score()).isNotNull();
    assertThat(solved.error()).isNull();
    assertThat(solved.unassigned()).isZero();
    assertThat(solved.publication().state()).isEqualTo(Publication.DRAFT);
    assertThat(store.solutions).containsKey(run.id());
    assertThat(service.list(false)).containsExactly(solved);

    ExamSchedule schedule = service.schedule(run.id()).orElseThrow();
    assertThat(schedule.getExams()).hasSize(EXAMS).allMatch(e -> e.getSlot() != null);
    assertThat(ExamScheduleService.unassigned(schedule)).isZero();
    assertThat(schedule.getScore()).hasToString(solved.score());
    assertThat(service.violations(run.id())).isPresent();
  }

  @Test
  void a_run_without_a_time_limit_takes_the_default_shows_its_progress_and_can_be_stopped() {
    ExamRun run = service.start(session(), null).orElseThrow();

    assertThat(run.timeLimitSeconds()).isEqualTo(30);
    ExamRun live = service.find(run.id()).orElseThrow();
    assertThat(live.status()).isEqualTo(RunStatus.SOLVING);
    assertThat(live.unassigned()).isBetween(0, EXAMS);
    assertThat(service.list(false)).hasSize(1).allMatch(r -> r.status() == RunStatus.SOLVING);
    assertThat(service.schedule(run.id())).isPresent();

    service.stop(run.id());

    assertThat(awaitEnd(run.id()).status()).isEqualTo(RunStatus.SOLVED);
  }

  @Test
  void the_live_progress_carries_the_score_of_the_best_schedule() {
    ExamRun run = service.start(session(), 30).orElseThrow();
    long deadline = System.nanoTime() + Duration.ofSeconds(20).toNanos();
    ExamRun live = service.find(run.id()).orElseThrow();
    while (live.score() == null && System.nanoTime() < deadline) {
      pause();
      live = service.find(run.id()).orElseThrow();
    }

    assertThat(live.score()).isNotNull();
    assertThat(live.status()).isEqualTo(RunStatus.SOLVING);
    assertThat(store.runs.get(run.id()).score()).isNull();
    service.stop(run.id());
    awaitEnd(run.id());
  }

  @Test
  void a_run_stopped_before_its_solver_starts_still_ends() {
    try (SolverManager<ExamSchedule, UUID> oneSolver =
        SolverManager.create(
            ExamSolving.factory(Duration.ofSeconds(60)),
            new SolverManagerConfig().withParallelSolverCount("1"))) {
      ExamScheduleService queued = serviceWith(oneSolver);
      UUID session = session();
      ExamRun busy = queued.start(session, 30).orElseThrow();
      ExamRun waiting = queued.start(session, 30).orElseThrow();

      queued.stop(waiting.id());

      ExamRun ended = store.runs.get(waiting.id());
      assertThat(ended.status()).isEqualTo(RunStatus.SOLVED);
      assertThat(ended.finishedAt()).isNotNull();
      assertThat(ended.unassigned()).isEqualTo(UNPLACED);
      assertThat(store.solutions).containsKey(waiting.id());
      queued.stop(busy.id());
    }
  }

  @Test
  void a_finished_run_is_not_stopped_again() {
    ExamRun run = stored(RunStatus.SOLVED);

    assertThat(service.stop(run.id())).contains(run);
    assertThat(service.stop(UUID.randomUUID())).isEmpty();
  }

  @Test
  void a_run_that_has_ended_keeps_its_end_when_reported_again() {
    ExamRun solved = stored(RunStatus.SOLVED);
    ExamSchedule problem = service.schedule(solved.id()).orElseThrow();

    service.finish(solved.id(), problem);
    service.fail(solved.id(), new IllegalStateException("late"));

    assertThat(store.runs.get(solved.id())).isEqualTo(solved);
    assertThat(store.solutions).doesNotContainKey(solved.id());
  }

  @Test
  void the_end_of_an_unknown_run_is_not_stored() {
    UUID unknown = UUID.randomUUID();
    ExamSchedule problem = service.schedule(stored(RunStatus.FAILED).id()).orElseThrow();

    service.finish(unknown, problem);
    service.fail(unknown, new IllegalStateException("late"));

    assertThat(store.runs).doesNotContainKey(unknown);
    assertThat(store.solutions).isEmpty();
  }

  @Test
  void a_failure_of_a_solving_run_is_stored() {
    ExamRun solving = stored(RunStatus.SOLVING);

    service.fail(solving.id(), new IllegalStateException("boom"));

    ExamRun failed = store.runs.get(solving.id());
    assertThat(failed.status()).isEqualTo(RunStatus.FAILED);
    assertThat(failed.error()).isEqualTo("boom");
    assertThat(failed.finishedAt()).isNotNull();
    assertThat(failed.unassigned()).isEqualTo(EXAMS);
    assertThat(failed.publication()).isNull();
    assertThat(store.solutions).doesNotContainKey(solving.id());
  }

  @Test
  void a_schedule_that_cannot_be_stored_fails_its_run() {
    ExamRun solving = stored(RunStatus.SOLVING);
    ExamSchedule problem = service.schedule(solving.id()).orElseThrow();
    store.failNextFinish = true;

    service.finish(solving.id(), problem);

    ExamRun failed = store.runs.get(solving.id());
    assertThat(failed.status()).isEqualTo(RunStatus.FAILED);
    assertThat(failed.error()).isEqualTo("disk full");
  }

  @Test
  void an_unknown_run_has_no_schedule_nor_violations() {
    UUID unknown = UUID.randomUUID();

    assertThat(service.find(unknown)).isEmpty();
    assertThat(service.schedule(unknown)).isEmpty();
    assertThat(service.violations(unknown)).isEmpty();
  }

  @Test
  void only_a_solved_run_has_ignored_wishes() {
    ExamRun solving = stored(RunStatus.SOLVING);
    ExamRun failed = stored(RunStatus.FAILED);

    assertThat(service.ignoredWishes(UUID.randomUUID())).isEmpty();
    assertThatThrownBy(() -> service.ignoredWishes(solving.id()))
        .isInstanceOf(RunNotSolvedException.class)
        .hasMessageContaining("още се изчислява");
    assertThatThrownBy(() -> service.ignoredWishes(failed.id()))
        .isInstanceOf(RunNotSolvedException.class)
        .hasMessageContaining("неуспешно");
    assertThat(service.ignoredWishes(stored(RunStatus.SOLVED).id())).contains(List.of());
  }

  @Test
  void ignored_wishes_come_from_the_stored_schedule_never_from_the_live_one() {
    // The teacher wants no exam at all, so every placed exam of theirs ignores the wish.
    String teacher = "Синтетичен Преподавател Г";
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    ExamSessionInput never =
        new ExamSessionInput(
            input.synthetic(),
            input.session(),
            input.nonExamDays(),
            input.exams(),
            List.of(
                new ExamSessionInput.PreferenceInput(
                    teacher, PreferenceKind.UNWANTED, null, null, null, null, null)));
    UUID session = service.importSession(never, "test").id();
    AtomicReference<List<IgnoredPreference>> atTheEnd = new AtomicReference<>();
    // The run is stored as solved, but its live schedule is not dropped yet. Without its stored
    // placements, only the live schedule could still name a wish.
    store.onFinish =
        id -> {
          String placements = store.solutions.remove(id);
          atTheEnd.set(service.ignoredWishes(id).orElseThrow());
          store.solutions.put(id, placements);
        };

    ExamRun run = awaitEnd(service.start(session, 1).orElseThrow().id());

    assertThat(run.status()).isEqualTo(RunStatus.SOLVED);
    assertThat(atTheEnd.get()).isEmpty();
    assertThat(service.ignoredWishes(run.id()).orElseThrow())
        .isNotEmpty()
        .allMatch(one -> one.teacher().equals(teacher) && one.exam() != null);
  }

  @Test
  void a_run_whose_session_is_gone_has_no_schedule() {
    ExamRun orphan = ExamRun.started(UUID.randomUUID(), UUID.randomUUID(), now(), 1, EXAMS);
    store.create(orphan);

    assertThat(service.schedule(orphan.id())).isEmpty();
    assertThat(service.start(orphan.sessionId(), 1)).isEmpty();
  }

  @Test
  void a_stored_run_without_placements_is_the_unsolved_problem_with_a_score() {
    ExamRun run = stored(RunStatus.FAILED);

    ExamSchedule problem = service.schedule(run.id()).orElseThrow();

    assertThat(ExamScheduleService.unassigned(problem)).isEqualTo(UNPLACED);
    assertThat(problem.getScore()).isNotNull();
  }

  @Test
  void the_placements_of_a_run_have_no_score_and_no_weekly_classes() {
    weekly.published = mondayClass();
    ExamRun run = solvedRun(oneExam(TERM_MONDAY, true));

    ExamSchedule whole = service.schedule(run.id()).orElseThrow();
    ExamSchedule placed = service.placements(run.id()).orElseThrow();

    assertThat(whole.getScore()).isNotNull();
    assertThat(whole.getWeeklyClasses()).isNotEmpty();
    assertThat(placed.getScore()).isNull();
    assertThat(placed.getWeeklyClasses()).isEmpty();
    assertThat(ExamPlacements.of(placed)).isNotEmpty().isEqualTo(ExamPlacements.of(whole));
  }

  @Test
  void an_unknown_run_and_a_run_whose_session_is_gone_have_no_placements() {
    ExamRun run = stored(RunStatus.SOLVED);
    store.sessions.clear();

    assertThat(service.placements(run.id())).isEmpty();
    assertThat(service.placements(UUID.randomUUID())).isEmpty();
  }

  @Test
  void runs_left_solving_by_a_restart_are_failed_on_start() {
    ExamRun left = stored(RunStatus.SOLVING);
    ExamRun done = stored(RunStatus.SOLVED);

    service.onStart(null);
    service.onStart(null);

    assertThat(store.runs.get(left.id()).status()).isEqualTo(RunStatus.FAILED);
    assertThat(store.runs.get(left.id()).error()).isEqualTo("Прекъснато от рестарт");
    assertThat(store.runs.get(done.id())).isEqualTo(done);
  }

  @Test
  void published_and_cancelled_runs_are_listed_as_asked() {
    UUID session = session();
    ExamRun older = stored(RunStatus.SOLVED, session);
    ExamRun newer = stored(RunStatus.SOLVED, session);
    ExamRun other = stored(RunStatus.SOLVED);
    service.publish(other.id(), "maria");

    assertThat(service.publish(older.id(), "maria").orElseThrow().publication().publishedBy())
        .isEqualTo("maria");
    ExamRun published = service.publish(newer.id(), "ivan").orElseThrow();

    assertThat(published.publication().state()).isEqualTo(Publication.PUBLISHED);
    assertThat(store.runs.get(older.id()).isCancelled()).isTrue();
    assertThat(store.runs.get(other.id()).isPublic()).isTrue();
    assertThat(service.list(false)).extracting(ExamRun::id).containsExactly(other.id(), newer.id());
    assertThat(service.list(true))
        .extracting(ExamRun::id)
        .containsExactly(other.id(), newer.id(), older.id());

    ExamRun cancelled = service.cancel(newer.id(), "ivan").orElseThrow();

    assertThat(cancelled.publication().state()).isEqualTo(Publication.CANCELLED);
    assertThat(cancelled.publication().cancelledBy()).isEqualTo("ivan");
    assertThat(service.list(false)).extracting(ExamRun::id).containsExactly(other.id());
    assertThat(service.publish(UUID.randomUUID(), "maria")).isEmpty();
    assertThat(service.cancel(UUID.randomUUID(), "maria")).isEmpty();
  }

  @Test
  void unplaced_exams_are_counted() {
    ExamSchedule schedule = service.schedule(stored(RunStatus.FAILED).id()).orElseThrow();
    List<Exam> free = schedule.getExams().stream().filter(e -> !e.isPinned()).toList();
    Exam first = free.get(0);
    Exam second = free.get(1);

    first.place(first.getCandidateSlots().get(0), first.getCandidateRooms().get(0), false);
    second.setSlot(second.getCandidateSlots().get(0));
    assertThat(ExamScheduleService.unassigned(schedule)).isEqualTo(UNPLACED - 1);

    second.setSlot(null);
    second.setRoom(second.getCandidateRooms().get(0));
    assertThat(ExamScheduleService.unassigned(schedule)).isEqualTo(UNPLACED - 1);
  }

  /** A solved run of the example, with its places as they are stored. */
  private ExamRun source(UUID session) {
    ExamRun source = awaitEnd(service.start(session, 1).orElseThrow().id());
    assertThat(source.unassigned()).isZero();
    return source;
  }

  private List<ExamPlacement> places(UUID id) {
    return ExamPlacements.of(service.placements(id).orElseThrow());
  }

  @Test
  void a_fresh_run_has_no_source_and_no_moved_exams() {
    ExamRun solved = source(session());

    assertThat(solved.sourceId()).isNull();
    assertThat(solved.moved()).isNull();
  }

  @Test
  void a_run_from_a_draft_a_published_or_a_cancelled_schedule_starts_at_its_places() {
    UUID session = session();
    ExamRun source = source(session);
    List<ExamPlacement> places = places(source.id());

    ExamRun fromDraft = service.start(session, 1, source.id()).orElseThrow();
    service.publish(source.id(), "maria");
    ExamRun fromPublished = service.start(session, 1, source.id()).orElseThrow();
    service.cancel(source.id(), "maria");
    ExamRun fromCancelled = service.start(session, 1, source.id()).orElseThrow();

    for (ExamRun run : List.of(fromDraft, fromPublished, fromCancelled)) {
      assertThat(run.sourceId()).isEqualTo(source.id());
      assertThat(run.moved()).isNull();
      assertThat(run.unassigned()).isZero();
      ExamRun ended = awaitEnd(run.id());
      List<ExamPlacement> now = places(run.id());
      assertThat(ended.sourceId()).isEqualTo(source.id());
      assertThat(ended.moved())
          .isEqualTo((int) places.stream().filter(place -> !now.contains(place)).count());
      assertThat(service.schedule(run.id()).orElseThrow().getScore()).hasToString(ended.score());
    }
    assertThat(places(source.id())).isEqualTo(places);
  }

  @Test
  void an_unknown_foreign_or_unsolved_source_is_refused_and_nothing_is_stored() {
    UUID session = session();
    ExamRun foreign = stored(RunStatus.SOLVED);
    ExamRun solving = stored(RunStatus.SOLVING, session);
    ExamRun failed = stored(RunStatus.FAILED, session);
    int before = store.runs.size();

    assertThat(service.start(session, 1, UUID.randomUUID())).isEmpty();
    assertThat(service.start(UUID.randomUUID(), 1, foreign.id())).isEmpty();
    assertThatThrownBy(() -> service.start(session, 1, foreign.id()))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("от друга сесия");
    assertThatThrownBy(() -> service.start(session, 1, solving.id()))
        .isInstanceOf(EditConflictException.class)
        .hasMessageContaining("още се изчислява");
    assertThatThrownBy(() -> service.start(session, 1, failed.id()))
        .isInstanceOf(EditConflictException.class)
        .hasMessageContaining("неуспешно");
    assertThat(store.runs).hasSize(before);
    assertThat(service.hasSession(session)).isTrue();
    assertThat(service.hasSession(UUID.randomUUID())).isFalse();
  }

  /** A solving run from the source, and its schedule with one exam moved to another free place. */
  private ExamSchedule oneMoved(ExamRun run, List<ExamPlacement> places) {
    store.create(run);
    ExamSchedule schedule =
        ExamSolveFixtures.service().problem(ExamSolveFixtures.synthetic(), Fixtures.rooms());
    ExamPlacements.startFrom(schedule, places);
    Exam exam = schedule.getExams().stream().filter(e -> !e.isPinned()).findFirst().orElseThrow();
    exam.setSlot(
        exam.getCandidateSlots().stream()
            .filter(slot -> !slot.equals(exam.getSlot()))
            .findFirst()
            .orElseThrow());
    return schedule;
  }

  @Test
  void the_stored_score_of_a_run_from_a_source_has_no_points_of_e19() {
    UUID session = session();
    ExamRun source = source(session);
    ExamRun run = ExamRun.started(UUID.randomUUID(), session, now(), 1, EXAMS).from(source.id());
    ExamSchedule schedule = oneMoved(run, places(source.id()));
    assertThat(ExamSolveFixtures.service().explain(schedule))
        .filteredOn(violation -> violation.rule().specRule().equals("E19"))
        .singleElement()
        .satisfies(violation -> assertThat(violation.score()).isEqualTo("-2soft"));

    service.finish(run.id(), schedule);

    ExamRun ended = store.runs.get(run.id());
    assertThat(ended.status()).isEqualTo(RunStatus.SOLVED);
    assertThat(ended.moved()).isEqualTo(1);
    assertThat(service.schedule(run.id()).orElseThrow().getScore()).hasToString(ended.score());
    assertThat(service.violations(run.id()).orElseThrow())
        .noneMatch(violation -> violation.rule().specRule().equals("E19"));
  }

  @Test
  void a_run_that_has_just_ended_is_read_from_the_store_and_not_from_its_live_schedule() {
    UUID session = session();
    ExamRun source = source(session);
    AtomicReference<ExamSchedule> atTheEnd = new AtomicReference<>();
    store.onFinish = id -> atTheEnd.set(service.schedule(id).orElseThrow());

    ExamRun ended = awaitEnd(service.start(session, 1, source.id()).orElseThrow().id());

    assertThat(atTheEnd.get().getScore()).hasToString(ended.score());
    assertThat(atTheEnd.get().getExams()).noneMatch(Exam::movedFromOldPlace);
  }

  @Test
  void
      a_run_from_a_source_stopped_before_its_solver_starts_counts_against_the_places_of_the_start() {
    try (SolverManager<ExamSchedule, UUID> oneSolver =
        SolverManager.create(
            ExamSolving.factory(Duration.ofSeconds(60)),
            new SolverManagerConfig().withParallelSolverCount("1"))) {
      ExamScheduleService queued = serviceWith(oneSolver);
      UUID session = session();
      ExamRun source = source(session);
      ExamRun busy = queued.start(session, 30).orElseThrow();
      ExamRun waiting = queued.start(session, 30, source.id()).orElseThrow();
      // The source is changed by hand meanwhile.
      store.solutions.put(source.id(), "[]");

      queued.stop(waiting.id());

      ExamRun ended = store.runs.get(waiting.id());
      assertThat(ended.status()).isEqualTo(RunStatus.SOLVED);
      assertThat(ended.sourceId()).isEqualTo(source.id());
      assertThat(ended.moved()).isZero();
      assertThat(ended.unassigned()).isZero();
      assertThat(ended.score()).isEqualTo(source.score());
      queued.stop(busy.id());
    }
  }

  @Test
  void a_failed_run_from_a_source_has_no_moved_exams() {
    UUID session = session();
    ExamRun run =
        ExamRun.started(UUID.randomUUID(), session, now(), 1, EXAMS)
            .from(stored(RunStatus.SOLVED, session).id());
    store.create(run);

    service.fail(run.id(), new IllegalStateException("boom"));

    ExamRun failed = store.runs.get(run.id());
    assertThat(failed.status()).isEqualTo(RunStatus.FAILED);
    assertThat(failed.sourceId()).isEqualTo(run.sourceId());
    assertThat(failed.moved()).isNull();
  }

  private static final LocalDate TERM_MONDAY = LocalDate.of(2026, 10, 5);
  private static final WeeklyCheck.Source SOURCE =
      new WeeklyCheck.Source(
          UUID.randomUUID(), "Зимен", OffsetDateTime.parse("2026-09-01T09:00:00Z"));

  /** Two lecture halls: the weekly class is in the first one. */
  private static final List<Room> HALLS =
      Fixtures.rooms().stream()
          .filter(room -> room.type() == RoomType.LECTURE_HALL && !room.isShared())
          .limit(2)
          .toList();

  /** One exam on one day at 09:00, in one of the two halls or fixed in the first one. */
  private static ExamSessionInput oneExam(LocalDate day, boolean fixedInTheFirst) {
    String fixed =
        fixedInTheFirst
            ? ", \"fixed\": {\"date\": \"%s\", \"start\": \"09:00\", \"room\": \"%s\"}"
                .formatted(day, HALLS.getFirst().id())
            : "";
    String document =
        """
        {"synthetic": true, "session": {"kind": "REGULAR", "studyForm": "PART_TIME",
          "firstDay": "%1$s", "lastDay": "%1$s", "startTimes": ["09:00"]},
         "exams": [{"id": "e1", "discipline": "Бази данни", "examiners": ["Н. Непознат"],
          "students": 10, "groups": [{"specialty": "СИТ", "course": 2, "group": "1"}],
          "rooms": ["%2$s", "%3$s"]%4$s}]}
        """
            .formatted(day, HALLS.get(0).id(), HALLS.get(1).id(), fixed);
    try {
      return Fixtures.mapper().readValue(document, ExamSessionInput.class);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  /** A published timetable with one class on Mondays from the third hour in the first hall. */
  private static PublishedTimetables.Published mondayClass() {
    Lesson lesson =
        LessonMother.lesson()
            .subject("Физика")
            .at(DayOfWeek.MONDAY, 3)
            .in(HALLS.getFirst())
            .build();
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            HALLS,
            List.of(),
            List.of(lesson.getTeacher()),
            List.of(lesson),
            ConstraintWeights.defaults().overrides());
    return new PublishedTimetables.Published(SOURCE, timetable, LocalDate.of(2026, 9, 14));
  }

  private ExamRun solvedRun(ExamSessionInput input) {
    UUID session = service.importSession(input, "в семестъра").id();
    return awaitEnd(service.start(session, 1).orElseThrow().id());
  }

  @Test
  void an_exam_in_the_term_gets_the_free_room_and_not_the_one_with_a_weekly_class() {
    weekly.published = mondayClass();

    ExamRun run = solvedRun(oneExam(TERM_MONDAY, false));

    assertThat(run.status()).isEqualTo(RunStatus.SOLVED);
    Exam exam = service.schedule(run.id()).orElseThrow().getExams().getFirst();
    assertThat(exam.assignedRoom().id()).isEqualTo(HALLS.get(1).id());
    assertThat(service.weeklyCheck(run.id()))
        .contains(
            new WeeklyCheck(
                WeeklyCheck.State.CHECKED,
                SOURCE,
                1,
                List.of(new UncheckedExaminer("Н. Непознат", UncheckedExaminer.Reason.NOT_FOUND))));
  }

  @Test
  void a_solved_run_keeps_its_score_and_names_the_class_whatever_is_published_later() {
    weekly.published = mondayClass();
    ExamRun run = solvedRun(oneExam(TERM_MONDAY, true));
    List<ExamViolation> violations = service.violations(run.id()).orElseThrow();
    WeeklyCheck check = service.weeklyCheck(run.id()).orElseThrow();

    weekly.published = null;

    assertThat(service.schedule(run.id()).orElseThrow().getScore()).hasToString(run.score());
    assertThat(run.score()).startsWith("-");
    assertThat(service.violations(run.id())).contains(violations);
    assertThat(service.weeklyCheck(run.id())).contains(check);
    assertThat(violations)
        .filteredOn(violation -> violation.rule().specRule().equals("E17"))
        .singleElement()
        .satisfies(violation -> {
          assertThat(violation.hard()).isTrue();
          assertThat(violation.examples()).singleElement().asString().contains("Физика");
        });
  }

  @Test
  void without_a_published_timetable_a_run_ends_as_before_and_says_so() {
    ExamRun run = solvedRun(oneExam(TERM_MONDAY, true));

    assertThat(run.status()).isEqualTo(RunStatus.SOLVED);
    assertThat(run.score()).startsWith("0hard/");
    assertThat(service.weeklyCheck(run.id()).orElseThrow().state())
        .isEqualTo(WeeklyCheck.State.NO_TIMETABLE);
  }

  @Test
  void a_session_after_the_last_teaching_week_has_no_classes_but_names_the_timetable() {
    weekly.published = mondayClass();

    ExamRun run = solvedRun(oneExam(LocalDate.of(2027, 1, 25), false));

    assertThat(service.weeklyCheck(run.id()))
        .contains(new WeeklyCheck(WeeklyCheck.State.NO_CLASSES, SOURCE, 0, List.of()));
  }

  @Test
  void importing_a_session_reads_no_weekly_timetable() {
    service.importSession(oneExam(TERM_MONDAY, false), "внос");
    assertThat(weekly.asked).isZero();
  }

  @Test
  void a_run_without_a_record_says_so_and_ignores_the_published_timetable() {
    UUID session = service.importSession(oneExam(TERM_MONDAY, true), "стара").id();
    ExamRun old = stored(RunStatus.SOLVED, session);
    List<ExamViolation> before = service.violations(old.id()).orElseThrow();

    weekly.published = mondayClass();

    assertThat(service.violations(old.id())).contains(before);
    assertThat(before).noneMatch(violation -> violation.rule().specRule().equals("E17"));
    assertThat(service.weeklyCheck(old.id())).contains(WeeklyCheck.notRecorded());
    assertThat(service.weeklyCheck(UUID.randomUUID())).isEmpty();
  }

  private ExamScheduleService serviceWith(SolverManager<ExamSchedule, UUID> solvers) {
    return new ExamScheduleService(
        solvers,
        ExamSolveFixtures.service(),
        FixedRooms.of(Fixtures.rooms()),
        weekly,
        store,
        Fixtures.mapper(),
        PlanningMetrics.unregistered(),
        30);
  }

  private UUID session() {
    return service.importSession(ExamSolveFixtures.synthetic(), "test").id();
  }

  private ExamRun stored(RunStatus status) {
    return stored(status, session());
  }

  private ExamRun stored(RunStatus status, UUID session) {
    ExamRun run = ExamRun.started(UUID.randomUUID(), session, now(), 1, EXAMS);
    store.create(run);
    if (status != RunStatus.SOLVING) {
      store.finish(run.id(), status, now(), null, null, null, EXAMS);
      store.solutions.remove(run.id());
    }
    return store.runs.get(run.id());
  }

  private static ExamSessionInput withSession(
      ExamSessionInput input,
      LocalDate first,
      LocalDate last,
      @Nullable List<java.time.DayOfWeek> weekdays) {
    ExamSessionInput.Session s = input.session();
    return new ExamSessionInput(
        input.synthetic(),
        new ExamSessionInput.Session(
            s.kind(),
            s.studyForm(),
            s.academicYear(),
            s.semester(),
            first,
            last,
            weekdays,
            s.startTimes(),
            s.minDaysBetween()),
        input.nonExamDays(),
        input.exams(),
        input.teacherPreferences());
  }

  private ExamRun awaitEnd(UUID id) {
    long deadline = System.nanoTime() + Duration.ofSeconds(30).toNanos();
    while (System.nanoTime() < deadline) {
      ExamRun run = service.find(id).orElseThrow();
      if (run.status() != RunStatus.SOLVING) {
        return run;
      }
      pause();
    }
    throw new AssertionError("run " + id + " did not end");
  }

  private static void pause() {
    try {
      Thread.sleep(20);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException(e);
    }
  }

  private static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.UTC);
  }

  /** The published weekly timetable a test chooses; none at first. */
  private static final class OneTimetable extends PublishedTimetables {
    @Nullable Published published;
    int asked;

    OneTimetable() {
      super(null, null, null);
    }

    @Override
    public Optional<Published> newest() {
      asked++;
      return Optional.ofNullable(published);
    }
  }

  /** Sessions, runs and placements in memory, newest first. */
  private static final class MemoryExams extends ExamStore {
    final Map<UUID, StoredSession> sessions = new LinkedHashMap<>();
    final Map<UUID, ExamRun> runs = new LinkedHashMap<>();
    final Map<UUID, String> solutions = new LinkedHashMap<>();
    final Map<UUID, String> weekly = new LinkedHashMap<>();
    final List<UUID> documentsRead = new ArrayList<>();
    boolean failNextFinish;
    Consumer<UUID> onFinish = id -> {};

    MemoryExams() {
      super(null, null, null);
    }

    @Override
    public synchronized void saveSession(StoredSession session) {
      sessions.put(session.id(), session);
    }

    @Override
    public synchronized Optional<StoredSession> session(UUID id) {
      documentsRead.add(id);
      return Optional.ofNullable(sessions.get(id));
    }

    @Override
    public synchronized List<SessionListing> sessions(Set<UUID> ids) {
      documentsRead.addAll(ids);
      return ids.stream()
          .map(sessions::get)
          .filter(Objects::nonNull)
          .map(MemoryExams::listing)
          .toList();
    }

    @Override
    public synchronized List<SessionListing> sessions() {
      return List.copyOf(sessions.values()).reversed().stream().map(MemoryExams::listing).toList();
    }

    /** Takes the settings out of the document, as the database does. */
    private static SessionListing listing(StoredSession stored) {
      try {
        String settings =
            new ObjectMapper().readTree(stored.inputJson()).required("session").toString();
        return new SessionListing(
            stored.id(), stored.name(), stored.importedAt(), stored.examCount(), settings);
      } catch (JsonProcessingException e) {
        throw new IllegalStateException(e);
      }
    }

    @Override
    public synchronized void create(ExamRun run) {
      runs.put(run.id(), run);
    }

    @Override
    public synchronized void create(ExamRun run, String weeklyTimetableJson) {
      create(run);
      weekly.put(run.id(), weeklyTimetableJson);
    }

    @Override
    public synchronized Optional<String> weeklyTimetableJson(UUID id) {
      return Optional.ofNullable(weekly.get(id));
    }

    @Override
    public synchronized void finish(
        UUID id,
        RunStatus status,
        OffsetDateTime finishedAt,
        @Nullable String score,
        @Nullable String solutionJson,
        @Nullable String error,
        int unassigned,
        @Nullable Integer moved) {
      if (failNextFinish) {
        failNextFinish = false;
        throw new IllegalStateException("disk full");
      }
      ExamRun run = runs.get(id);
      if (run == null) {
        return;
      }
      runs.put(
          id,
          new ExamRun(
              id,
              run.sessionId(),
              status,
              run.createdAt(),
              finishedAt,
              run.timeLimitSeconds(),
              run.examCount(),
              unassigned,
              score,
              error,
              status == RunStatus.SOLVED
                  ? bg.tuvarna.timetable.planning.entity.PublicationState.draft()
                  : null,
              0,
              run.sourceId(),
              moved));
      if (solutionJson != null) {
        solutions.put(id, solutionJson);
      }
      onFinish.accept(id);
    }

    @Override
    public synchronized Optional<ExamRun> transition(
        UUID id, Publication.Action action, String by, OffsetDateTime at) {
      ExamRun run = runs.get(id);
      if (run == null) {
        return Optional.empty();
      }
      ExamRun next = run.with(action, by, at);
      if (action == Publication.Action.PUBLISH) {
        runs.replaceAll((other, value) ->
            !other.equals(id) && value.sessionId().equals(run.sessionId()) && value.isPublic()
                ? value.with(Publication.Action.CANCEL, by, at)
                : value);
      }
      runs.put(id, next);
      return Optional.of(next);
    }

    @Override
    public synchronized int failUnfinished(OffsetDateTime now, String reason) {
      List<UUID> solving = new ArrayList<>();
      runs.forEach((id, run) -> {
        if (run.status() == RunStatus.SOLVING) {
          solving.add(id);
        }
      });
      solving.forEach(id -> finish(id, RunStatus.FAILED, now, null, null, reason, 0));
      return solving.size();
    }

    @Override
    public synchronized Optional<ExamRun> find(UUID id) {
      return Optional.ofNullable(runs.get(id));
    }

    @Override
    public synchronized List<ExamRun> list() {
      return List.copyOf(runs.values()).reversed();
    }

    @Override
    public synchronized Optional<String> solutionJson(UUID id) {
      return Optional.ofNullable(solutions.get(id));
    }
  }
}
