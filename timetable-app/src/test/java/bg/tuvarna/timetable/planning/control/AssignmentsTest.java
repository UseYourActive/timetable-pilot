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
}
