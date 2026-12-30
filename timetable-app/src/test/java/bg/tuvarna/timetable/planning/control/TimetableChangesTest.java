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
import static org.assertj.core.api.Assertions.tuple;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonChange;
import bg.tuvarna.timetable.planning.entity.LessonChange.Kind;
import bg.tuvarna.timetable.planning.entity.LessonChange.Placement;
import bg.tuvarna.timetable.planning.entity.LessonMatches;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableDiff;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Comparing two timetables of the same dataset class by class (F2, F14). */
class TimetableChangesTest {

  private static final UUID OLDER = UUID.randomUUID();
  private static final Timeslot MON_1 = new Timeslot(DayOfWeek.MONDAY, 1);
  private static final Timeslot MON_3 = new Timeslot(DayOfWeek.MONDAY, 3);
  private static final Timeslot TUE_5 = new Timeslot(DayOfWeek.TUESDAY, 5);

  private final LessonSpec algorithms =
      lesson().teacher(T1).groups(A, B).subject("Алгоритми").spec();
  private final LessonSpec databases = lesson().teacher(T2).groups(OTHER).subject("Бази").spec();
  private final LessonSpec networks = lesson().teacher(T1).groups(A).subject("Мрежи").spec();

  @Test
  void two_identical_timetables_give_no_changes() {
    Timetable older = timetable(at(algorithms, MON_1, HALL), at(databases, MON_3, HALL));
    Timetable newer = timetable(at(algorithms, MON_1, HALL), at(databases, MON_3, HALL));

    TimetableDiff diff = TimetableChanges.compare(older, newer, OLDER);

    assertThat(diff.lines()).isEmpty();
    assertThat(diff.teachers()).isZero();
    assertThat(diff.groups()).isZero();
    assertThat(diff.against()).isEqualTo(OLDER);
  }

  @Test
  void a_class_moved_to_another_hour_is_one_moved_line_for_one_teacher_and_its_cohorts() {
    Timetable older = timetable(at(algorithms, MON_1, HALL), at(databases, MON_3, HALL));
    Timetable newer = timetable(at(algorithms, TUE_5, HALL_2), at(databases, MON_3, HALL));

    TimetableDiff diff = TimetableChanges.compare(older, newer, OLDER);

    assertThat(diff.lines()).hasSize(1);
    LessonChange line = diff.lines().getFirst();
    assertThat(line.kind()).isEqualTo(Kind.MOVED);
    assertThat(line.spec().id()).isEqualTo(algorithms.id());
    assertThat(line.before()).isEqualTo(new Placement(MON_1, HALL.id()));
    assertThat(line.after()).isEqualTo(new Placement(TUE_5, HALL_2.id()));
    assertThat(diff.teachers()).isEqualTo(1);
    // Subgroups а and б of group 1 are one whole group.
    assertThat(diff.groups()).isEqualTo(1);
    assertThat(diff.byGroup().values())
        .singleElement()
        .extracting(TimetableDiff.Cohort::count)
        .isEqualTo(1);
  }

  @Test
  void a_class_with_two_groups_counts_for_both() {
    LessonSpec joint = lesson().teacher(T2).groups(A, OTHER).subject("Обща").spec();
    Timetable older = timetable(at(joint, MON_1, HALL), at(networks, MON_3, HALL));
    Timetable newer = timetable(at(joint, MON_3, HALL_2), at(networks, TUE_5, HALL));

    TimetableDiff diff = TimetableChanges.compare(older, newer, OLDER);

    assertThat(diff.lines()).hasSize(2);
    assertThat(diff.teachers()).isEqualTo(2);
    assertThat(diff.groups()).isEqualTo(2);
    assertThat(diff.byGroup().get(A.cohortKey()).count()).isEqualTo(2);
    assertThat(diff.byGroup().get(OTHER.cohortKey()).count()).isEqualTo(1);
    assertThat(diff.byTeacher()).containsEntry(T1, 1).containsEntry(T2, 1);
  }

  @Test
  void a_class_that_changed_only_its_room_is_moved() {
    Timetable older = timetable(at(algorithms, MON_1, HALL));
    Timetable newer = timetable(at(algorithms, MON_1, HALL_2));

    TimetableDiff diff = TimetableChanges.compare(older, newer, OLDER);

    assertThat(diff.lines()).extracting(LessonChange::kind).containsExactly(Kind.MOVED);
  }

  @Test
  void a_class_that_changed_only_its_pin_is_not_listed() {
    Timetable older = timetable(at(algorithms, MON_1, HALL));
    Lesson pinned = at(algorithms, MON_1, HALL);
    pinned.setPinned(true);
    Timetable newer = timetable(pinned);

    assertThat(TimetableChanges.compare(older, newer, OLDER).lines()).isEmpty();
  }

  @Test
  void a_class_unplaced_in_the_newer_one_is_removed_and_the_reverse_is_added() {
    Timetable older = timetable(at(algorithms, MON_1, HALL), new Lesson(databases, List.of(HALL)));
    Timetable newer = timetable(new Lesson(algorithms, List.of(HALL)), at(databases, MON_3, HALL));

    TimetableDiff diff = TimetableChanges.compare(older, newer, OLDER);

    assertThat(diff.lines())
        .extracting(line -> line.spec().id(), LessonChange::kind)
        .containsExactlyInAnyOrder(
            tuple(algorithms.id(), Kind.REMOVED), tuple(databases.id(), Kind.ADDED));
    LessonChange removed = line(diff, algorithms);
    assertThat(removed.before()).isEqualTo(new Placement(MON_1, HALL.id()));
    assertThat(removed.after()).isNull();
    LessonChange added = line(diff, databases);
    assertThat(added.before()).isNull();
    assertThat(added.after()).isEqualTo(new Placement(MON_3, HALL.id()));
  }

  @Test
  void a_class_no_longer_in_the_newer_one_is_removed() {
    Timetable older = timetable(at(algorithms, MON_1, HALL), at(databases, MON_3, HALL));
    Timetable newer = timetable(at(databases, MON_3, HALL));

    assertThat(TimetableChanges.compare(older, newer, OLDER).lines())
        .extracting(LessonChange::kind)
        .containsExactly(Kind.REMOVED);
  }

  @Test
  void part_time_classes_compare_by_date_and_hour() {
    LessonSpec partTime = lesson().teacher(T1).groups(A).subject("Задочно").spec();
    LocalDate first = LocalDate.of(2026, 10, 3);
    LocalDate second = LocalDate.of(2026, 10, 10);
    // Same weekday and hour, another date: moved, and the dates are in the line.
    Timetable older = timetable(at(partTime, Timeslot.on(first, 1), HALL));
    Timetable newer = timetable(at(partTime, Timeslot.on(second, 1), HALL));

    TimetableDiff diff = TimetableChanges.compare(older, newer, OLDER);

    assertThat(diff.lines())
        .singleElement()
        .satisfies(line -> {
          assertThat(line.kind()).isEqualTo(Kind.MOVED);
          assertThat(line.before().timeslot().date()).isEqualTo(first);
          assertThat(line.after().timeslot().date()).isEqualTo(second);
        });
    Timetable same = timetable(at(partTime, Timeslot.on(first, 1), HALL));
    assertThat(TimetableChanges.compare(older, same, OLDER).lines()).isEmpty();
  }

  @Test
  void lines_are_sorted_by_teacher_then_day_then_hour_whatever_the_input_order() {
    LessonSpec late = lesson().teacher(T1).groups(OTHER).subject("Късно").spec();
    List<Lesson> before =
        List.of(
            at(algorithms, MON_1, HALL),
            at(databases, MON_1, HALL_2),
            at(late, MON_3, HALL),
            at(networks, MON_3, HALL_2));
    List<Lesson> after =
        List.of(
            at(networks, MON_1, HALL),
            at(late, TUE_5, HALL),
            at(databases, TUE_5, HALL_2),
            at(algorithms, MON_3, HALL));
    TimetableDiff diff = TimetableChanges.compare(timetable(before), timetable(after), OLDER);
    List<Lesson> reversed = new ArrayList<>(after).reversed();
    TimetableDiff again = TimetableChanges.compare(timetable(before), timetable(reversed), OLDER);

    // T2 "ГЛ АС ВТОРИ" sorts before T1 "ДОЦ ПЪРВИ"; T1's classes by day and hour.
    assertThat(diff.lines())
        .extracting(line -> line.spec().id())
        .containsExactly(databases.id(), networks.id(), algorithms.id(), late.id());
    assertThat(again.lines()).isEqualTo(diff.lines());
    assertThat(diff.byTeacher().keySet()).containsExactly(T2, T1);
  }

  @Test
  void across_imports_pairs_are_compared_and_the_same_id_of_another_class_is_no_pair() {
    LessonSpec added = lesson().teacher(T2).groups(B).subject("Нова").id(databases.id()).spec();
    LessonSpec sameDatabases =
        lesson().teacher(T2).groups(OTHER).subject("Бази").id(networks.id()).spec();
    LessonSpec sameAlgorithms =
        lesson().teacher(T1).groups(A, B).subject("Алгоритми").id("shifted").spec();
    LessonSpec unplaced = lesson().teacher(T1).groups(OTHER).subject("Без място").spec();
    LessonMatches matches =
        LessonMatcher.match(
            List.of(algorithms, databases, networks),
            List.of(added, sameDatabases, sameAlgorithms, unplaced));
    LocalDate date = LocalDate.of(2026, 9, 1);
    LessonSpec partTime = lesson().teacher(T1).hours(3).spec();
    Timetable older =
        timetable(
            at(algorithms, MON_1, HALL),
            at(databases, MON_3, HALL),
            at(networks, TUE_5, HALL),
            at(partTime, Timeslot.on(date, 2), HALL));
    Timetable newer =
        timetable(
            at(added, MON_3, HALL),
            at(sameDatabases, TUE_5, HALL),
            at(sameAlgorithms, MON_1, HALL),
            new Lesson(unplaced, List.of(HALL), null, null),
            at(partTime, Timeslot.on(date.plusDays(1), 2), HALL));

    TimetableDiff diff = TimetableChanges.compare(older, newer, matches, OLDER);

    assertThat(diff.against()).isEqualTo(OLDER);
    assertThat(diff.lines())
        .containsExactlyInAnyOrder(
            new LessonChange(added, Kind.ADDED, null, new Placement(MON_3, HALL.id())),
            new LessonChange(
                sameDatabases,
                Kind.MOVED,
                new Placement(MON_3, HALL.id()),
                new Placement(TUE_5, HALL.id())),
            new LessonChange(networks, Kind.REMOVED, new Placement(TUE_5, HALL.id()), null));
    // Inside one import the part-time class is compared as before.
    assertThat(line(TimetableChanges.compare(older, newer, OLDER), partTime).kind())
        .isEqualTo(Kind.MOVED);
  }

  private static LessonChange line(TimetableDiff diff, LessonSpec spec) {
    return diff.lines().stream()
        .filter(l -> l.spec().id().equals(spec.id()))
        .findFirst()
        .orElseThrow();
  }

  private static Lesson at(LessonSpec spec, Timeslot slot, Room room) {
    return new Lesson(spec, List.of(HALL, HALL_2), slot, room);
  }

  private static Timetable timetable(Lesson... lessons) {
    return timetable(List.of(lessons));
  }

  private static Timetable timetable(List<Lesson> lessons) {
    return new Timetable(
        List.of(),
        List.of(HALL, HALL_2),
        List.of(),
        List.of(T1, T2),
        lessons,
        ConstraintWeights.defaults().overrides());
  }
}
