package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.DayOfWeek;
import java.util.List;
import org.junit.jupiter.api.Test;

class AssignmentsTest {

  @Test
  void round_trip_keeps_every_placement() {
    LessonSpec a = lesson().spec();
    LessonSpec b = lesson().spec();
    Timetable solved =
        ProblemBuilder.build(
            List.of(a, b), List.of(), List.of(HALL, LAB), ConstraintWeights.defaults().overrides());
    solved.getLessons().get(0).setTimeslot(new Timeslot(DayOfWeek.MONDAY, 3));
    solved.getLessons().get(0).setRoom(HALL);
    List<Assignment> stored = Assignments.of(solved);
    assertThat(stored).containsExactly(new Assignment(a.id(), DayOfWeek.MONDAY, 3, "608 Е"));

    Timetable fresh =
        ProblemBuilder.build(
            List.of(a, b), List.of(), List.of(HALL, LAB), ConstraintWeights.defaults().overrides());
    assertThat(Assignments.apply(fresh, stored)).isEqualTo(1);
    Lesson placed = fresh.getLessons().get(0);
    assertThat(placed.slot()).isEqualTo(new Timeslot(DayOfWeek.MONDAY, 3));
    assertThat(placed.assignedRoom()).isEqualTo(HALL);
    assertThat(fresh.getLessons().get(1).isAssigned()).isFalse();
  }

  @Test
  void a_part_time_class_keeps_its_date() throws Exception {
    LessonSpec weekly = lesson().spec();
    LessonSpec partTime = lesson().hours(3).spec();
    java.time.LocalDate date = java.time.LocalDate.of(2026, 9, 1);
    bg.tuvarna.timetable.planning.entity.PartTimePeriod period =
        new bg.tuvarna.timetable.planning.entity.PartTimePeriod(
            date, date.plusDays(4), java.util.Set.of());
    Timetable solved =
        ProblemBuilder.build(
            List.of(weekly),
            List.of(partTime),
            period,
            List.of(),
            List.of(),
            List.of(HALL, LAB),
            ConstraintWeights.defaults().overrides());
    Lesson dated = solved.getLessons().get(1);
    dated.setTimeslot(Timeslot.on(date, 2));
    dated.setRoom(HALL);
    com.fasterxml.jackson.databind.ObjectMapper mapper =
        new com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules();
    String json = mapper.writeValueAsString(Assignments.of(solved));
    List<Assignment> stored =
        mapper.readValue(json, new com.fasterxml.jackson.core.type.TypeReference<>() {});
    assertThat(stored).singleElement().extracting(Assignment::date).isEqualTo(date);

    Timetable fresh =
        ProblemBuilder.build(
            List.of(weekly),
            List.of(partTime),
            period,
            List.of(),
            List.of(),
            List.of(HALL, LAB),
            ConstraintWeights.defaults().overrides());
    Assignments.apply(fresh, stored);
    assertThat(fresh.getLessons().get(1).slot()).isEqualTo(Timeslot.on(date, 2));
    assertThat(fresh.getLessons().get(1).getCandidateTimeslots())
        .contains(fresh.getLessons().get(1).slot());
  }

  @Test
  void unknown_lessons_or_rooms_are_skipped() {
    LessonSpec a = lesson().spec();
    Timetable fresh =
        ProblemBuilder.build(
            List.of(a), List.of(), List.of(HALL), ConstraintWeights.defaults().overrides());
    int applied =
        Assignments.apply(
            fresh,
            List.of(
                new Assignment("gone", DayOfWeek.MONDAY, 1, "608 Е"),
                new Assignment(a.id(), DayOfWeek.MONDAY, 1, "no such room")));
    assertThat(applied).isZero();
    assertThat(fresh.getLessons().getFirst().isAssigned()).isFalse();
  }

  @Test
  void pins_are_stored_with_the_assignments() throws Exception {
    LessonSpec a = lesson().spec();
    Timetable timetable = problem(a);
    Lesson lesson = timetable.getLessons().getFirst();
    lesson.setTimeslot(new Timeslot(DayOfWeek.MONDAY, 3));
    lesson.setRoom(HALL);
    lesson.setPinned(true);

    var mapper = new com.fasterxml.jackson.databind.ObjectMapper();
    String json = mapper.writeValueAsString(Assignments.of(timetable));
    List<Assignment> read =
        mapper.readValue(
            json, new com.fasterxml.jackson.core.type.TypeReference<List<Assignment>>() {});
    assertThat(read).containsExactly(new Assignment(a.id(), DayOfWeek.MONDAY, 3, "608 Е", true));

    Timetable loaded = problem(a);
    Assignments.apply(loaded, read);
    assertThat(loaded.getLessons().getFirst().isPinned()).isTrue();
  }

  @Test
  void assignments_stored_before_pins_existed_are_not_pinned() throws Exception {
    List<Assignment> read =
        new com.fasterxml.jackson.databind.ObjectMapper()
            .readValue(
                "[{\"lessonId\":\"x\",\"day\":\"MONDAY\",\"startHour\":1,\"roomId\":\"608 Е\"}]",
                new com.fasterxml.jackson.core.type.TypeReference<List<Assignment>>() {});
    assertThat(read).containsExactly(new Assignment("x", DayOfWeek.MONDAY, 1, "608 Е"));
  }

  @Test
  void start_from_remembers_the_placement_and_counts_moved_classes() {
    LessonSpec a = lesson().spec();
    LessonSpec b = lesson().spec();
    Timetable timetable = problem(a, b);
    int placed =
        Assignments.startFrom(
            timetable,
            List.of(
                new Assignment(a.id(), DayOfWeek.MONDAY, 3, "608 Е", true),
                new Assignment(b.id(), DayOfWeek.TUESDAY, 1, "608 Е")));
    assertThat(placed).isEqualTo(2);
    Lesson first = timetable.getLessons().get(0);
    Lesson second = timetable.getLessons().get(1);
    assertThat(first.isPinned()).isTrue();
    assertThat(first.getStartTimeslot()).isEqualTo(new Timeslot(DayOfWeek.MONDAY, 3));
    assertThat(first.getStartRoom()).isEqualTo(HALL);
    assertThat(Assignments.moved(timetable)).isZero();

    second.setTimeslot(new Timeslot(DayOfWeek.WEDNESDAY, 1));
    assertThat(Assignments.moved(timetable)).isEqualTo(1);
  }

  @Test
  void start_from_leaves_a_class_unplaced_when_its_stored_place_is_no_longer_allowed() {
    LessonSpec a = lesson().spec();
    Timetable timetable = problem(a);
    // Hour 2 is no start time for a two-hour class (R1), so it is outside the value range.
    int placed =
        Assignments.startFrom(
            timetable, List.of(new Assignment(a.id(), DayOfWeek.MONDAY, 2, "608 Е", true)));
    Lesson lesson = timetable.getLessons().getFirst();
    assertThat(placed).isZero();
    assertThat(lesson.isAssigned()).isFalse();
    assertThat(lesson.isPinned()).isFalse();
    assertThat(lesson.getStartTimeslot()).isNull();
  }

  @Test
  void a_recognised_class_whose_old_place_is_not_allowed_any_more_starts_unplaced_and_unpinned() {
    LessonSpec a = lesson().subject("Алгоритми").spec();
    LessonSpec b = lesson().subject("Бази").spec();
    LessonSpec c = lesson().subject("Мрежи").spec();
    // The corrected import: ids moved on by one, and a wish for another room.
    LessonSpec newA = lesson().subject("Алгоритми").id(b.id()).allowedRooms(LAB.id()).spec();
    LessonSpec newB = lesson().subject("Бази").id(c.id()).spec();
    LessonSpec added = lesson().subject("Нова").id(a.id()).spec();
    Timetable timetable = problem(added, newA, newB);
    List<Assignment> stored =
        List.of(
            new Assignment(a.id(), DayOfWeek.MONDAY, 3, HALL.id(), true),
            new Assignment(b.id(), DayOfWeek.TUESDAY, 1, HALL.id(), true),
            new Assignment(c.id(), DayOfWeek.FRIDAY, 1, HALL.id(), true));

    int placed =
        Assignments.startFrom(
            timetable,
            Assignments.translate(
                stored, LessonMatcher.match(List.of(a, b, c), List.of(added, newA, newB))));

    assertThat(placed).isEqualTo(1);
    assertThat(Assignments.of(timetable))
        .containsExactly(new Assignment(newB.id(), DayOfWeek.TUESDAY, 1, HALL.id(), true));
    assertThat(timetable.getLessons())
        .extracting(Lesson::isPinned)
        .containsExactly(false, false, true);
  }

  private static Timetable problem(LessonSpec... specs) {
    return ProblemBuilder.build(
        List.of(specs), List.of(), List.of(HALL, LAB), ConstraintWeights.defaults().overrides());
  }

  @Test
  void a_stored_class_stays_in_a_room_that_was_closed() {
    LessonSpec a = lesson().spec();
    LessonSpec b = lesson().spec();
    Timetable timetable = withClosedHall(a, b);

    int applied = Assignments.apply(timetable, inTheHall(a, b));

    assertThat(applied).isEqualTo(2);
    assertThat(timetable.getLessons())
        .allSatisfy(lesson -> {
          assertThat(lesson.assignedRoom().id()).isEqualTo(HALL.id());
          assertThat(lesson.assignedRoom().closed()).isTrue();
          assertThat(lesson.getCandidateRooms())
              .as("scoring accepts only a candidate")
              .contains(lesson.assignedRoom());
        });
    assertThat(timetable.getLessons()).extracting(Lesson::isPinned).containsExactly(true, false);
  }

  @Test
  void start_from_takes_pinned_and_other_classes_out_of_a_closed_room() {
    LessonSpec a = lesson().spec();
    LessonSpec b = lesson().spec();
    Timetable timetable = withClosedHall(a, b);

    assertThat(Assignments.startFrom(timetable, inTheHall(a, b))).isZero();

    assertThat(timetable.getLessons())
        .noneMatch(Lesson::isAssigned)
        .noneMatch(Lesson::isPinned)
        .allSatisfy(lesson -> assertThat(lesson.getCandidateRooms()).containsExactly(LAB));
  }

  private static Timetable withClosedHall(LessonSpec... specs) {
    return ProblemBuilder.build(
        List.of(specs),
        List.of(),
        List.of(FixedRooms.closed(HALL), LAB),
        ConstraintWeights.defaults().overrides());
  }

  private static List<Assignment> inTheHall(LessonSpec pinned, LessonSpec other) {
    return List.of(
        new Assignment(pinned.id(), DayOfWeek.MONDAY, 3, HALL.id(), true),
        new Assignment(other.id(), DayOfWeek.TUESDAY, 1, HALL.id()));
  }
}
