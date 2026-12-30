package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import ai.timefold.solver.core.api.solver.SolverManager;
import ai.timefold.solver.core.config.solver.SolverConfig;
import ai.timefold.solver.core.config.solver.SolverManagerConfig;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonChange;
import bg.tuvarna.timetable.planning.entity.LessonMatches;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Move;
import bg.tuvarna.timetable.planning.entity.MoveResult;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomChoice;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.RuleChange;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableDiff;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import bg.tuvarna.timetable.settings.control.FixedSettings;
import com.fasterxml.jackson.core.JsonProcessingException;
import java.io.UncheckedIOException;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

/**
 * Moving, pinning and comparing stored timetables and solving again from one (F2, F14, F15),
 * without a database. Only the last part solves; everything else works on stored assignments.
 */
class TimetableServiceEditTest {

  private static final UUID DATASET = UUID.randomUUID();
  private static final UUID OTHER_DATASET = UUID.randomUUID();
  private static final UUID UNKNOWN = UUID.randomUUID();

  /** Three lectures; the first two have the same teacher. */
  private static final LessonSpec ALGORITHMS = lesson().teacher(T1).groups(A).spec();

  private static final LessonSpec DATABASES = lesson().teacher(T1).groups(B).spec();
  private static final LessonSpec NETWORKS = lesson().teacher(T2).groups(OTHER).spec();

  /** Two imports with a part-time class; in the second one the ids moved on to other classes. */
  private static final UUID BEFORE = UUID.randomUUID();

  private static final UUID CORRECTED = UUID.randomUUID();

  private static final LessonSpec PART_TIME = lesson().teacher(T2).groups(B).hours(3).spec();
  private static final LessonSpec ADDED =
      lesson().teacher(T2).groups(A).subject("Нова").id(ALGORITHMS.id()).spec();
  private static final LessonSpec SAME_ALGORITHMS =
      lesson().teacher(T1).groups(A).id(DATABASES.id()).spec();
  private static final LessonSpec SAME_DATABASES =
      lesson().teacher(T1).groups(B).id(NETWORKS.id()).spec();

  private static final Timeslot MONDAY = new Timeslot(DayOfWeek.MONDAY, 1);
  private static final Timeslot TUESDAY = new Timeslot(DayOfWeek.TUESDAY, 1);
  private static final Timeslot WEDNESDAY = new Timeslot(DayOfWeek.WEDNESDAY, 1);

  /** Late on Friday: the solver leaves it when it can. */
  private static final Timeslot FRIDAY_LATE = new Timeslot(DayOfWeek.FRIDAY, 9);

  /** Every class has a place and no hard rule is broken. */
  private static final List<Assignment> PLACES =
      List.of(
          at(ALGORITHMS, MONDAY, HALL),
          at(DATABASES, TUESDAY, HALL),
          at(NETWORKS, WEDNESDAY, HALL));

  private final SolverManager<Timetable, UUID> solverManager =
      SolverManager.create(SolverConfig.createFromXmlResource("solverConfig.xml"));
  private final MemoryRuns store = new MemoryRuns();
  private final TimetableService service = serviceWith(solverManager);

  @AfterEach
  void close() {
    solverManager.close();
  }

  // Moving a class

  @Test
  void a_preview_of_a_move_returns_both_scores_and_saves_nothing() {
    TimetableRun run = draft(PLACES);
    Snapshot stored = snapshot(run);
    String before = scoreOf(run);
    // The same classes with the move already made: the score the preview has to give.
    String expected =
        scoreOf(
            draft(
                List.of(
                    at(ALGORITHMS, MONDAY, HALL),
                    at(DATABASES, MONDAY, HALL_2),
                    at(NETWORKS, WEDNESDAY, HALL))));

    MoveResult result =
        service
            .move(run.id(), new Move(DATABASES.id(), MONDAY, HALL_2.id(), run.version()), true)
            .orElseThrow();

    assertThat(result.scoreBefore()).isEqualTo(before);
    assertThat(result.score()).isEqualTo(expected).isNotEqualTo(before);
    assertThat(result.saved()).isFalse();
    assertThat(result.version()).isEqualTo(run.version());
    assertThat(result.feasible()).as("one teacher in two rooms at once").isFalse();
    assertThat(result.changes()).extracting(RuleChange::rule).contains(Rule.TEACHER_CONFLICT);
    assertThat(result.violations())
        .extracting(ViolationSummary::rule)
        .contains(Rule.TEACHER_CONFLICT);
    assertThat(snapshot(run)).isEqualTo(stored);
  }

  @Test
  void a_move_saves_the_new_place_and_returns_a_higher_version() {
    TimetableRun run = draft(PLACES);

    MoveResult result =
        service
            .move(run.id(), new Move(NETWORKS.id(), FRIDAY_LATE, HALL_2.id(), run.version()), false)
            .orElseThrow();

    assertThat(result.saved()).isTrue();
    assertThat(result.version()).isEqualTo(run.version() + 1);
    assertThat(result.feasible()).isTrue();
    TimetableRun saved = store.runs.get(run.id());
    assertThat(saved.version()).isEqualTo(result.version());
    assertThat(saved.score()).isEqualTo(result.score()).isEqualTo(scoreOf(run));
    assertThat(saved.unassigned()).isZero();
    assertThat(places(run))
        .containsExactly(
            at(ALGORITHMS, MONDAY, HALL),
            at(DATABASES, TUESDAY, HALL),
            at(NETWORKS, FRIDAY_LATE, HALL_2));
  }

  @Test
  void a_move_in_a_timetable_with_an_unplaced_class_breaks_no_hard_rule_but_is_not_feasible() {
    TimetableRun run = draft(PLACES.subList(0, 2));

    MoveResult result =
        service
            .move(run.id(), new Move(DATABASES.id(), WEDNESDAY, null, run.version()), false)
            .orElseThrow();

    assertThat(result.score()).startsWith("0hard/");
    assertThat(result.feasible()).isFalse();
    assertThat(store.runs.get(run.id()).unassigned()).isEqualTo(1);
  }

  @Test
  void an_unknown_run_or_one_without_its_dataset_has_no_class_to_move() {
    TimetableRun orphan = draft(OTHER_DATASET, PLACES);
    Snapshot stored = snapshot(orphan);

    assertThat(service.move(UNKNOWN, toFriday(0), false)).isEmpty();
    assertThat(service.move(orphan.id(), toFriday(orphan.version()), false)).isEmpty();

    assertThat(store.runs).containsOnlyKeys(orphan.id());
    assertThat(snapshot(orphan)).isEqualTo(stored);
  }

  @ParameterizedTest
  @EnumSource(value = RunStatus.class, names = "SOLVED", mode = EnumSource.Mode.EXCLUDE)
  void a_run_that_is_not_solved_refuses_a_move_and_a_preview(RunStatus status) {
    TimetableRun run = stored(DATASET, status, null, null, PLACES);

    for (boolean preview : List.of(true, false)) {
      assertRefused(
          run,
          () -> service.move(run.id(), toFriday(run.version()), preview),
          "не е завършен успешно");
    }
  }

  // The rooms of a class

  @Test
  void the_rooms_of_a_class_are_free_unless_another_stored_class_has_them_then() {
    TimetableRun run = draft(PLACES);
    Snapshot stored = snapshot(run);

    assertThat(service.lessonRooms(run.id(), DATABASES.id(), MONDAY).orElseThrow())
        .contains(new RoomChoice(HALL, false), new RoomChoice(HALL_2, true));
    assertThat(service.lessonRooms(run.id(), DATABASES.id(), TUESDAY).orElseThrow())
        .contains(new RoomChoice(HALL, true), new RoomChoice(HALL_2, true));
    assertThat(snapshot(run)).isEqualTo(stored);
  }

  @Test
  void an_unknown_run_or_one_without_its_dataset_has_no_rooms_for_a_class() {
    TimetableRun orphan = draft(OTHER_DATASET, PLACES);

    assertThat(service.lessonRooms(UNKNOWN, DATABASES.id(), MONDAY)).isEmpty();
    assertThat(service.lessonRooms(orphan.id(), DATABASES.id(), MONDAY)).isEmpty();
  }

  @ParameterizedTest
  @EnumSource(value = RunStatus.class, names = "SOLVED", mode = EnumSource.Mode.EXCLUDE)
  void a_run_that_is_not_solved_refuses_to_list_rooms(RunStatus status) {
    TimetableRun run = stored(DATASET, status, null, null, PLACES);

    assertRefused(
        run, () -> service.lessonRooms(run.id(), DATABASES.id(), MONDAY), "не е завършен успешно");
  }

  @Test
  void a_move_with_an_old_version_is_refused() {
    TimetableRun run = draft(PLACES);

    for (boolean preview : List.of(true, false)) {
      assertRefused(
          run,
          () -> service.move(run.id(), toFriday(run.version() - 1), preview),
          "променен от друг потребител");
    }
  }

  @Test
  void a_published_timetable_can_be_previewed_but_not_changed() {
    TimetableRun run = published(DATASET, PLACES);

    assertThat(service.move(run.id(), toFriday(run.version()), true)).isPresent();
    assertRefused(
        run, () -> service.move(run.id(), toFriday(run.version()), false), "е публикуван");
  }

  // Pinning classes

  @Test
  void pinning_saves_the_pin_with_a_higher_version_and_unpinning_takes_it_back() {
    TimetableRun run = draft(PLACES);
    String score = scoreOf(run);

    TimetableRun pinned =
        service.pin(run.id(), List.of(DATABASES.id()), true, run.version()).orElseThrow();

    assertThat(pinned).isEqualTo(store.runs.get(run.id()));
    assertThat(pinned.version()).isEqualTo(run.version() + 1);
    assertThat(pinned.score()).isEqualTo(score);
    assertThat(pinned.unassigned()).isZero();
    assertThat(places(run))
        .containsExactly(PLACES.get(0), pinned(DATABASES, TUESDAY, HALL), PLACES.get(2));

    TimetableRun unpinned =
        service.pin(run.id(), List.of(DATABASES.id()), false, pinned.version()).orElseThrow();

    assertThat(unpinned.version()).isEqualTo(run.version() + 2);
    assertThat(places(run)).isEqualTo(PLACES);
  }

  @Test
  void an_unknown_run_or_one_without_its_dataset_has_no_class_to_pin() {
    TimetableRun orphan = draft(OTHER_DATASET, PLACES);
    Snapshot stored = snapshot(orphan);
    List<String> lessons = List.of(DATABASES.id());

    assertThat(service.pin(UNKNOWN, lessons, true, 0)).isEmpty();
    assertThat(service.pin(orphan.id(), lessons, true, orphan.version())).isEmpty();

    assertThat(store.runs).containsOnlyKeys(orphan.id());
    assertThat(snapshot(orphan)).isEqualTo(stored);
  }

  @ParameterizedTest
  @EnumSource(value = RunStatus.class, names = "SOLVED", mode = EnumSource.Mode.EXCLUDE)
  void a_run_that_is_not_solved_refuses_a_pin(RunStatus status) {
    // Without its dataset, so that only the check of the service itself can refuse it.
    TimetableRun run = stored(OTHER_DATASET, status, null, null, PLACES);

    assertRefused(
        run,
        () -> service.pin(run.id(), List.of(DATABASES.id()), true, run.version()),
        "не е завършен успешно");
  }

  @Test
  void a_pin_with_an_old_version_is_refused() {
    // Without its dataset, so that only the check of the service itself can refuse it.
    TimetableRun run = draft(OTHER_DATASET, PLACES);

    assertRefused(
        run,
        () -> service.pin(run.id(), List.of(DATABASES.id()), true, run.version() - 1),
        "променен от друг потребител");
  }

  // Comparing two timetables

  @Test
  void a_re_solve_is_compared_with_its_source_and_not_with_the_published_timetable() {
    TimetableRun source = draft(PLACES);
    published(DATASET, PLACES.subList(0, 1));
    TimetableRun run = fromSource(source.id());

    assertNetworksMoved(service.changes(run.id(), null).orElseThrow(), source);
  }

  @Test
  void a_run_without_a_source_is_compared_with_the_published_timetable_of_its_dataset() {
    TimetableRun published = published(DATASET, PLACES);
    // Newer ones that must not be taken: a draft, and the published timetable of another dataset.
    draft(PLACES.subList(0, 1));
    published(OTHER_DATASET, PLACES);
    TimetableRun fresh = draft(networksMoved());
    TimetableRun sourceGone = fromSource(UNKNOWN);

    assertNetworksMoved(service.changes(fresh.id(), null).orElseThrow(), published);
    assertNetworksMoved(service.changes(sourceGone.id(), null).orElseThrow(), published);
  }

  @Test
  void a_named_timetable_is_compared_instead_of_the_source() {
    TimetableRun named = draft(PLACES);
    TimetableRun run = fromSource(draft(networksMoved()).id());

    assertNetworksMoved(service.changes(run.id(), named.id()).orElseThrow(), named);
  }

  @Test
  void nothing_to_compare_with_gives_an_empty_comparison() {
    TimetableRun source = draft(PLACES);
    TimetableRun run = fromSource(source.id());
    TimetableRun onlyPublished = published(DATASET, PLACES);
    store.runs.remove(source.id());

    assertThat(service.changes(run.id(), run.id())).contains(TimetableDiff.none());
    assertThat(service.changes(onlyPublished.id(), null)).contains(TimetableDiff.none());

    store.runs.remove(onlyPublished.id());
    assertThat(service.changes(run.id(), null)).contains(TimetableDiff.none());
  }

  @Test
  void an_unknown_run_or_a_missing_dataset_has_no_comparison() {
    TimetableRun run = draft(PLACES);
    TimetableRun orphan = draft(OTHER_DATASET, PLACES);
    TimetableRun secondOrphan = draft(OTHER_DATASET, PLACES);

    assertThat(service.changes(UNKNOWN, run.id())).isEmpty();
    assertThat(service.changes(run.id(), UNKNOWN)).isEmpty();
    assertThat(service.changes(orphan.id(), secondOrphan.id())).isEmpty();
  }

  @Test
  void a_run_of_another_import_is_compared_by_the_content_of_its_weekly_classes() {
    TimetableRun source = draft(BEFORE, withPartTime(PLACES, 1));
    TimetableRun run =
        stored(
            CORRECTED,
            RunStatus.SOLVED,
            PublicationState.draft(),
            source.id(),
            withPartTime(
                List.of(
                    at(ADDED, WEDNESDAY, HALL),
                    at(SAME_ALGORITHMS, MONDAY, HALL),
                    at(SAME_DATABASES, FRIDAY_LATE, HALL)),
                2));

    TimetableDiff diff = service.changes(run.id(), null).orElseThrow();

    assertThat(diff.against()).as("the source of the run").isEqualTo(source.id());
    assertThat(diff.lines())
        .extracting(LessonChange::kind, line -> line.spec().id())
        .containsExactlyInAnyOrder(
            tuple(LessonChange.Kind.ADDED, ADDED.id()),
            tuple(LessonChange.Kind.MOVED, SAME_DATABASES.id()),
            tuple(LessonChange.Kind.REMOVED, NETWORKS.id()));
    assertThat(service.changes(run.id(), source.id())).contains(diff);
  }

  @Test
  void a_run_whose_import_is_gone_has_no_comparison_with_one_of_another_import() {
    TimetableRun run = draft(PLACES);
    TimetableRun orphan = draft(OTHER_DATASET, PLACES);

    assertThat(service.changes(run.id(), orphan.id())).isEmpty();
    assertThat(service.changes(orphan.id(), run.id())).isEmpty();
  }

  @Test
  void the_recognised_new_and_removed_classes_are_counted_before_the_start() {
    TimetableRun run = draft(BEFORE, PLACES);

    LessonMatches other = service.classMatches(run.id(), CORRECTED).orElseThrow();
    assertThat(List.of(other.recognised(), other.added(), other.removed()))
        .containsExactly(2, 1, 1);
    LessonMatches same = service.classMatches(run.id(), BEFORE).orElseThrow();
    assertThat(List.of(same.recognised(), same.added(), same.removed())).containsExactly(3, 0, 0);

    assertThat(service.classMatches(UNKNOWN, CORRECTED)).isEmpty();
    assertThat(service.classMatches(run.id(), UNKNOWN)).isEmpty();
  }

  @ParameterizedTest
  @EnumSource(value = RunStatus.class, names = "SOLVED", mode = EnumSource.Mode.EXCLUDE)
  void the_classes_of_an_unfinished_run_are_not_counted(RunStatus status) {
    TimetableRun run = stored(BEFORE, status, null, null, PLACES);

    assertRefused(
        run, () -> service.classMatches(run.id(), CORRECTED), "само от успешно завършен разпис");
    assertThat(service.classMatches(run.id(), UNKNOWN)).isEmpty();
  }

  @ParameterizedTest
  @EnumSource(value = RunStatus.class, names = "SOLVED", mode = EnumSource.Mode.EXCLUDE)
  void an_unfinished_run_is_not_compared_on_either_side(RunStatus status) {
    TimetableRun run = draft(PLACES);
    TimetableRun unfinished = stored(DATASET, status, null, null, PLACES);

    for (ThrowingCallable comparison :
        List.<ThrowingCallable>of(
            () -> service.changes(unfinished.id(), run.id()),
            () -> service.changes(run.id(), unfinished.id()))) {
      assertThatThrownBy(comparison)
          .isInstanceOf(IllegalArgumentException.class)
          .hasMessageContaining(unfinished.id() + " е " + status);
    }
  }

  // Solving again from a timetable

  @Test
  void a_run_from_a_source_begins_with_its_places_and_pins() {
    List<Assignment> places = List.of(pinned(ALGORITHMS, FRIDAY_LATE, HALL_2), PLACES.get(1));
    TimetableRun source = draft(places);
    // The only solver is busy, so the second run still shows what it begins with.
    try (SolverManager<Timetable, UUID> oneSolver =
        SolverManager.create(
            SolverConfig.createFromXmlResource("solverConfig.xml"),
            new SolverManagerConfig().withParallelSolverCount("1"))) {
      TimetableService queued = serviceWith(oneSolver);
      TimetableRun busy = queued.start(DATASET, 30).orElseThrow();

      TimetableRun run = queued.start(DATASET, 30, source.id()).orElseThrow();

      assertThat(run.sourceTimetableId()).isEqualTo(source.id());
      assertThat(run.lessonCount()).isEqualTo(3);
      assertThat(run.unassigned()).isEqualTo(1);
      assertThat(store.runs).containsEntry(run.id(), run);
      assertThat(Assignments.of(queued.solution(run.id()).orElseThrow())).isEqualTo(places);

      queued.stop(run.id());

      TimetableRun ended = store.runs.get(run.id());
      assertThat(ended.status()).isEqualTo(RunStatus.SOLVED);
      assertThat(ended.moved()).as("nothing was solved, so nothing moved").isZero();
      assertThat(places(run)).isEqualTo(places);
      queued.stop(busy.id());
    }
  }

  @Test
  void a_run_from_another_import_begins_with_the_places_and_pins_of_the_recognised_classes() {
    TimetableRun source =
        draft(
            BEFORE,
            withPartTime(
                List.of(
                    pinned(ALGORITHMS, FRIDAY_LATE, HALL_2),
                    at(DATABASES, TUESDAY, HALL),
                    pinned(NETWORKS, WEDNESDAY, HALL)),
                1));
    // The only solver is busy, so the second run still shows what it begins with.
    try (SolverManager<Timetable, UUID> oneSolver =
        SolverManager.create(
            SolverConfig.createFromXmlResource("solverConfig.xml"),
            new SolverManagerConfig().withParallelSolverCount("1"))) {
      TimetableService queued = serviceWith(oneSolver);
      TimetableRun busy = queued.start(DATASET, 30).orElseThrow();

      TimetableRun run = queued.start(CORRECTED, 30, source.id()).orElseThrow();

      assertThat(run.sourceTimetableId()).isEqualTo(source.id());
      assertThat(run.lessonCount()).isEqualTo(4);
      assertThat(run.unassigned()).as("the new and the part-time class").isEqualTo(2);
      Timetable start = queued.solution(run.id()).orElseThrow();
      assertThat(Assignments.of(start))
          .containsExactly(
              pinned(SAME_ALGORITHMS, FRIDAY_LATE, HALL_2), at(SAME_DATABASES, TUESDAY, HALL));
      assertThat(start.getLessons())
          .filteredOn(lesson -> !lesson.isAssigned())
          .hasSize(2)
          .noneMatch(Lesson::isPinned);

      queued.stop(run.id());
      assertThat(store.runs.get(run.id()).moved()).isZero();
      queued.stop(busy.id());
    }
  }

  @Test
  void a_solved_run_from_another_import_keeps_the_pinned_classes_and_counts_the_moved_ones() {
    TimetableRun source =
        draft(BEFORE, List.of(pinned(ALGORITHMS, FRIDAY_LATE, HALL_2), PLACES.get(1)));

    TimetableRun run = service.start(CORRECTED, 1, source.id()).orElseThrow();
    TimetableRun solved = awaitEnd(run.id());

    assertThat(solved.status()).isEqualTo(RunStatus.SOLVED);
    assertThat(solved.moved()).isNotNull();
    assertThat(places(run)).hasSize(4).contains(pinned(SAME_ALGORITHMS, FRIDAY_LATE, HALL_2));
  }

  @Test
  void a_solved_run_from_a_source_keeps_its_pinned_classes_and_counts_the_moved_ones() {
    Assignment pinned = pinned(ALGORITHMS, FRIDAY_LATE, HALL_2);
    // The second class has the same teacher at the same time, so the solver has to move it (R10).
    TimetableRun source = draft(List.of(pinned, at(DATABASES, FRIDAY_LATE, HALL), PLACES.get(2)));

    TimetableRun run = service.start(DATASET, 1, source.id()).orElseThrow();
    TimetableRun solved = awaitEnd(run.id());

    assertThat(solved.status()).isEqualTo(RunStatus.SOLVED);
    assertThat(solved.sourceTimetableId()).isEqualTo(source.id());
    assertThat(places(run)).hasSize(3).contains(pinned);
    TimetableDiff diff = service.changes(run.id(), null).orElseThrow();
    assertThat(diff.against()).isEqualTo(source.id());
    assertThat(diff.lines()).extracting(line -> line.spec().id()).contains(DATABASES.id());
    assertThat(solved.moved()).isEqualTo(diff.lines().size());
  }

  @Test
  void a_source_that_cannot_be_used_starts_no_run() {
    TimetableRun foreign = draft(OTHER_DATASET, PLACES);
    TimetableRun foreignFailed = stored(BEFORE, RunStatus.FAILED, null, null, PLACES);
    TimetableRun solving = stored(DATASET, RunStatus.SOLVING, null, null, PLACES);
    TimetableRun failed = stored(DATASET, RunStatus.FAILED, null, null, PLACES);

    assertThat(service.start(DATASET, 1, UNKNOWN)).isEmpty();
    assertThat(service.start(UNKNOWN, 1, solving.id())).isEmpty();
    assertThat(service.start(DATASET, 1, foreign.id())).as("its import is gone").isEmpty();
    for (TimetableRun unfinished : List.of(solving, failed, foreignFailed)) {
      assertThatThrownBy(() -> service.start(DATASET, 1, unfinished.id()))
          .isInstanceOf(EditConflictException.class)
          .hasMessageContaining("само от успешно завършен разпис");
    }

    assertThat(store.runs)
        .containsOnlyKeys(foreign.id(), foreignFailed.id(), solving.id(), failed.id());
  }

  /** What is stored of a run: its row and its assignments. */
  private record Snapshot(TimetableRun run, String solution) {}

  private Snapshot snapshot(TimetableRun run) {
    return new Snapshot(store.runs.get(run.id()), store.solutions.get(run.id()));
  }

  private void assertRefused(TimetableRun run, ThrowingCallable edit, String reason) {
    Snapshot stored = snapshot(run);

    assertThatThrownBy(edit).isInstanceOf(EditConflictException.class).hasMessageContaining(reason);

    assertThat(snapshot(run)).isEqualTo(stored);
  }

  /** The comparison of {@link #networksMoved()} with {@link #PLACES}. */
  private static void assertNetworksMoved(TimetableDiff diff, TimetableRun against) {
    assertThat(diff.against()).isEqualTo(against.id());
    assertThat(diff.lines())
        .extracting(LessonChange::kind, line -> line.spec().id(), LessonChange::after)
        .containsExactly(
            tuple(
                LessonChange.Kind.MOVED,
                NETWORKS.id(),
                new LessonChange.Placement(FRIDAY_LATE, HALL_2.id())));
  }

  private static List<Assignment> networksMoved() {
    return List.of(PLACES.get(0), PLACES.get(1), at(NETWORKS, FRIDAY_LATE, HALL_2));
  }

  private static Move toFriday(int version) {
    return new Move(DATABASES.id(), FRIDAY_LATE, null, version);
  }

  private static Assignment at(LessonSpec spec, Timeslot slot, Room room) {
    return new Assignment(spec.id(), slot.day(), slot.startHour(), room.id(), false);
  }

  private static Assignment pinned(LessonSpec spec, Timeslot slot, Room room) {
    return new Assignment(spec.id(), slot.day(), slot.startHour(), room.id(), true);
  }

  /** These places and the part-time class on a day of September. */
  private static List<Assignment> withPartTime(List<Assignment> weekly, int day) {
    LocalDate date = LocalDate.of(2026, 9, day);
    List<Assignment> all = new ArrayList<>(weekly);
    all.add(new Assignment(PART_TIME.id(), date.getDayOfWeek(), 2, HALL.id(), true, date));
    return all;
  }

  private String scoreOf(TimetableRun run) {
    return String.valueOf(service.solution(run.id()).orElseThrow().getScore());
  }

  /** The stored places of a run, read back from its JSON. */
  private List<Assignment> places(TimetableRun run) {
    return Assignments.of(service.assignments(run.id()).orElseThrow());
  }

  private TimetableRun draft(List<Assignment> places) {
    return draft(DATASET, places);
  }

  private TimetableRun draft(UUID dataset, List<Assignment> places) {
    return stored(dataset, RunStatus.SOLVED, PublicationState.draft(), null, places);
  }

  private TimetableRun published(UUID dataset, List<Assignment> places) {
    PublicationState published = PublicationState.draft().publish("planner", now());
    return stored(dataset, RunStatus.SOLVED, published, null, places);
  }

  /** A solved re-solve of this source that moved one class. */
  private TimetableRun fromSource(UUID source) {
    return stored(DATASET, RunStatus.SOLVED, PublicationState.draft(), source, networksMoved());
  }

  /** Stores a run that was already edited, so its version is not the 0 of a new one. */
  private TimetableRun stored(
      UUID dataset,
      RunStatus status,
      @Nullable PublicationState publication,
      @Nullable UUID source,
      List<Assignment> places) {
    TimetableRun run =
        new TimetableRun(
            UUID.randomUUID(),
            dataset,
            status,
            now(),
            now(),
            1,
            3,
            3 - places.size(),
            null,
            null,
            publication,
            4,
            source,
            null,
            null);
    store.create(run);
    try {
      store.solutions.put(run.id(), Fixtures.mapper().writeValueAsString(places));
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
    return run;
  }

  /** Waits for the end of a run of one second, at most two seconds longer. */
  private TimetableRun awaitEnd(UUID id) {
    long deadline = System.nanoTime() + Duration.ofSeconds(3).toNanos();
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

  private TimetableService serviceWith(SolverManager<Timetable, UUID> solvers) {
    List<LessonSpec> weekly = List.of(ALGORITHMS, DATABASES, NETWORKS);
    List<LessonSpec> corrected = List.of(ADDED, SAME_ALGORITHMS, SAME_DATABASES);
    Map<UUID, ImportResult> imports =
        Map.of(
            DATASET, dataset(weekly, List.of()),
            BEFORE, dataset(weekly, List.of(PART_TIME)),
            CORRECTED, dataset(corrected, List.of(PART_TIME)));
    return new TimetableService(
        solvers,
        new Datasets(imports),
        FixedRooms.of(List.of(HALL, HALL_2)),
        ConstraintWeights.defaults(),
        store,
        Fixtures.mapper(),
        FixedSettings.startingOn(LocalDate.of(2026, 9, 14)),
        DailyHours.of(DailyHoursLimits.DEFAULT),
        FixedAvailability.none(),
        FixedCommitments.none(),
        PlanningMetrics.unregistered(),
        30);
  }

  private static ImportResult dataset(List<LessonSpec> weekly, List<LessonSpec> partTime) {
    return new ImportResult(
        weekly,
        List.of(T1, T2),
        List.of(),
        new ImportCounts(2, 2, 3, 3, 0, 3, 0, 0),
        List.of(),
        List.of(),
        List.of(),
        partTime);
  }
}
