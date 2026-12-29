package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.GYM;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Move;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.DayOfWeek;
import java.util.List;
import org.junit.jupiter.api.Test;

class MovesTest {

  private static final Timeslot MONDAY_1 = new Timeslot(DayOfWeek.MONDAY, 1);
  private static final Timeslot TUESDAY_3 = new Timeslot(DayOfWeek.TUESDAY, 3);

  private final Lesson placed = new Lesson(lesson().spec(), List.of(HALL, HALL_2), MONDAY_1, HALL);
  private final Lesson unplaced = new Lesson(lesson().spec(), List.of(HALL, HALL_2));
  private final Timetable timetable =
      new Timetable(
          TimeGrid.timeslots(),
          List.of(HALL, HALL_2, GYM),
          List.of(A),
          List.of(T1),
          List.of(placed, unplaced),
          ConstraintWeights.defaults().overrides());

  @Test
  void a_new_time_keeps_the_room() {
    Lesson moved = Moves.apply(timetable, new Move(placed.getId(), TUESDAY_3, null, 0));

    assertThat(moved).isSameAs(placed);
    assertThat(placed.slot()).isEqualTo(TUESDAY_3);
    assertThat(placed.assignedRoom()).isEqualTo(HALL);
  }

  @Test
  void a_part_time_class_is_not_moved_by_hand() {
    Lesson partTime =
        new Lesson(
            lesson().hours(3).spec(),
            List.of(HALL, HALL_2),
            Timeslot.on(java.time.LocalDate.of(2026, 9, 1), 2),
            HALL);
    Timetable withPartTime =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, HALL_2),
            List.of(A),
            List.of(T1),
            List.of(partTime),
            ConstraintWeights.defaults().overrides());

    assertThatThrownBy(
            () -> Moves.apply(withPartTime, new Move(partTime.getId(), null, HALL_2.id(), 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Задочните занятия не се местят ръчно");
    assertThat(partTime.assignedRoom()).isEqualTo(HALL);
  }

  @Test
  void a_new_room_keeps_the_time() {
    Moves.apply(timetable, new Move(placed.getId(), null, HALL_2.id(), 0));

    assertThat(placed.slot()).isEqualTo(MONDAY_1);
    assertThat(placed.assignedRoom()).isEqualTo(HALL_2);
  }

  @Test
  void time_and_room_together_place_an_unplaced_class() {
    Moves.apply(timetable, new Move(unplaced.getId(), TUESDAY_3, HALL_2.id(), 0));

    assertThat(unplaced.slot()).isEqualTo(TUESDAY_3);
    assertThat(unplaced.assignedRoom()).isEqualTo(HALL_2);
  }

  @Test
  void unknown_class_room_or_start_time_is_refused_with_the_reason_and_changes_nothing() {
    assertThatThrownBy(() -> Moves.apply(timetable, new Move("nope", TUESDAY_3, null, 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Няма занятие nope");
    assertThatThrownBy(() -> Moves.apply(timetable, new Move(placed.getId(), null, "nope", 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Няма зала nope");
    assertThatThrownBy(() ->
            Moves.apply(
                timetable, new Move(placed.getId(), new Timeslot(DayOfWeek.MONDAY, 99), null, 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Няма начален час 99");
    assertThatThrownBy(() -> Moves.apply(timetable, new Move(placed.getId(), null, GYM.id(), 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("не отговаря на нуждите");

    assertThat(placed.slot()).isEqualTo(MONDAY_1);
    assertThat(placed.assignedRoom()).isEqualTo(HALL);
  }

  @Test
  void a_start_that_does_not_fit_the_day_is_refused() {
    Timeslot last =
        TimeGrid.timeslots().stream()
            .filter(slot -> !TimeGrid.timeslots(placed.getHours()).contains(slot))
            .findFirst()
            .orElseThrow();

    assertThatThrownBy(() -> Moves.apply(timetable, new Move(placed.getId(), last, null, 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("не може да започне");
  }

  @Test
  void an_unplaced_class_needs_both_time_and_room() {
    assertThatThrownBy(() -> Moves.apply(timetable, new Move(unplaced.getId(), TUESDAY_3, null, 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("посочете зала");
    assertThatThrownBy(
            () -> Moves.apply(timetable, new Move(unplaced.getId(), null, HALL_2.id(), 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("посочете ден");
    assertThat(unplaced.isAssigned()).isFalse();
  }

  @Test
  void a_move_without_time_and_room_is_refused() {
    assertThatThrownBy(() -> new Move(placed.getId(), null, null, 0))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Посочете");
  }

  @Test
  void a_move_into_a_closed_room_is_refused_and_says_so() {
    var spec = lesson().spec();
    Timetable timetable =
        ProblemBuilder.build(
            List.of(spec),
            List.of(),
            List.of(HALL, FixedRooms.closed(HALL_2)),
            ConstraintWeights.defaults().overrides());
    assertThatThrownBy(() ->
            Moves.apply(
                timetable, new Move(spec.id(), new Timeslot(DayOfWeek.MONDAY, 1), HALL_2.id(), 0)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Зала 212 Е е затворена");
  }

  @Test
  void a_class_in_a_closed_room_moves_to_another_time_there_and_is_not_offered_the_room() {
    var spec = lesson().spec();
    Room closed = FixedRooms.closed(HALL_2);
    Timetable timetable =
        ProblemBuilder.build(
            List.of(spec),
            List.of(),
            List.of(HALL, closed),
            ConstraintWeights.defaults().overrides());
    Timeslot monday = new Timeslot(DayOfWeek.MONDAY, 1);
    Timeslot tuesday = new Timeslot(DayOfWeek.TUESDAY, 1);
    Assignments.apply(
        timetable, List.of(new Assignment(spec.id(), DayOfWeek.MONDAY, 1, HALL_2.id())));

    assertThat(LessonRooms.at(timetable, spec.id(), monday))
        .extracting(choice -> choice.room().id())
        .containsExactly(HALL.id());
    var moved = Moves.apply(timetable, new Move(spec.id(), tuesday, HALL_2.id(), 0));
    assertThat(moved.slot()).isEqualTo(tuesday);
    assertThat(moved.assignedRoom()).isEqualTo(closed);
  }
}
