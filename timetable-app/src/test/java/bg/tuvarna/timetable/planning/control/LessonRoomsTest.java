package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.GYM;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomChoice;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/** Which rooms a class may use and which are free at a time (F2, F5, F15). */
class LessonRoomsTest {

  private static final Timeslot MONDAY_3 = new Timeslot(DayOfWeek.MONDAY, 3);
  private static final Timeslot TUESDAY_3 = new Timeslot(DayOfWeek.TUESDAY, 3);
  private static final LocalDate TERM_START = LocalDate.of(2026, 9, 14);

  /** Two hours on Monday from hour 3 in 608 Е; it may also use 212 Е. */
  private final Lesson asked = asked(WeekSet.fullTerm(), HALL, HALL_2);

  private static Lesson asked(WeekSet weeks, Room... candidates) {
    return new Lesson(
        lesson().weeks(weeks).spec(), List.of(candidates), MONDAY_3, List.of(candidates).get(0));
  }

  private static List<RoomChoice> rooms(Lesson asked, Timeslot slot, Lesson... others) {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, HALL_2, LAB, GYM),
            List.of(A),
            List.of(T1),
            Stream.concat(Stream.of(asked), Stream.of(others)).toList(),
            ConstraintWeights.defaults().overrides());
    return LessonRooms.at(timetable, asked.getId(), slot);
  }

  private static RoomChoice free(Room room) {
    return new RoomChoice(room, true);
  }

  private static RoomChoice taken(Room room) {
    return new RoomChoice(room, false);
  }

  @Test
  void only_the_candidate_rooms_sorted_by_id_and_the_class_itself_takes_none() {
    assertThat(rooms(asked, MONDAY_3)).containsExactly(free(HALL_2), free(HALL));
    assertThat(asked.slot()).isEqualTo(MONDAY_3);
    assertThat(asked.assignedRoom()).isEqualTo(HALL);
  }

  @Test
  void free_rooms_come_first_and_each_part_is_sorted_by_id() {
    Lesson many = asked(WeekSet.fullTerm(), HALL, LAB, GYM, HALL_2);

    assertThat(
            rooms(
                many,
                MONDAY_3,
                lesson().at(DayOfWeek.MONDAY, 3).in(HALL).build(),
                lesson().at(DayOfWeek.MONDAY, 3).in(HALL_2).build()))
        .containsExactly(free(LAB), free(GYM), taken(HALL_2), taken(HALL));
  }

  @Test
  void a_room_is_taken_at_the_asked_time_not_at_the_present_one() {
    Lesson tuesday = lesson().at(DayOfWeek.TUESDAY, 3).in(HALL_2).build();

    assertThat(rooms(asked, MONDAY_3, tuesday)).containsExactly(free(HALL_2), free(HALL));
    assertThat(rooms(asked, TUESDAY_3, tuesday)).containsExactly(free(HALL), taken(HALL_2));
  }

  @Test
  void a_class_that_overlaps_by_one_hour_takes_the_room() {
    assertThat(rooms(asked, MONDAY_3, lesson().hours(3).at(DayOfWeek.MONDAY, 1).in(HALL_2).build()))
        .containsExactly(free(HALL), taken(HALL_2));
  }

  @Test
  void classes_that_only_touch_the_hours_leave_the_room_free() {
    assertThat(
            rooms(
                asked,
                MONDAY_3,
                lesson().at(DayOfWeek.MONDAY, 1).in(HALL_2).build(),
                lesson().at(DayOfWeek.MONDAY, 5).in(HALL_2).build()))
        .containsExactly(free(HALL_2), free(HALL));
  }

  @Test
  void a_class_of_the_opposite_weeks_leaves_the_room_free() {
    Lesson odd = asked(WeekSet.fullTerm().oddWeeks(), HALL, HALL_2);

    assertThat(
            rooms(
                odd,
                MONDAY_3,
                lesson()
                    .weeks(WeekSet.fullTerm().evenWeeks())
                    .at(DayOfWeek.MONDAY, 3)
                    .in(HALL_2)
                    .build()))
        .containsExactly(free(HALL_2), free(HALL));
    assertThat(
            rooms(
                odd,
                MONDAY_3,
                lesson()
                    .weeks(WeekSet.fullTerm().oddWeeks())
                    .at(DayOfWeek.MONDAY, 3)
                    .in(HALL_2)
                    .build()))
        .containsExactly(free(HALL), taken(HALL_2));
  }

  @Test
  void a_sports_hall_is_shared_so_it_is_always_free() {
    assertThat(
            rooms(
                asked(WeekSet.fullTerm(), GYM),
                MONDAY_3,
                lesson().at(DayOfWeek.MONDAY, 3).in(GYM).build()))
        .containsExactly(free(GYM));
  }

  @Test
  void a_part_time_class_takes_the_room_only_when_the_two_can_meet() {
    assertThat(rooms(asked, MONDAY_3, partTime(TERM_START)))
        .containsExactly(free(HALL), taken(HALL_2));
    // A week before the term: the weekly class is not held then.
    assertThat(rooms(asked, MONDAY_3, partTime(TERM_START.minusWeeks(1))))
        .containsExactly(free(HALL_2), free(HALL));
  }

  private static Lesson partTime(LocalDate date) {
    Lesson lesson = lesson().hours(3).on(date, 2).in(HALL_2).build();
    lesson.setTermStart(TERM_START);
    return lesson;
  }

  @Test
  void a_class_without_a_place_takes_no_room_and_can_be_asked_about() {
    Lesson unplaced = new Lesson(lesson().spec(), List.of(HALL, HALL_2));

    assertThat(rooms(asked, MONDAY_3, unplaced)).containsExactly(free(HALL_2), free(HALL));
    assertThat(rooms(unplaced, MONDAY_3, asked)).containsExactly(free(HALL_2), taken(HALL));
  }

  @Test
  void an_unknown_or_part_time_class_or_a_start_it_may_not_use_is_refused_with_the_reason() {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, HALL_2),
            List.of(A),
            List.of(T1),
            List.of(asked, partTime(TERM_START)),
            ConstraintWeights.defaults().overrides());
    String partTime = timetable.getLessons().get(1).getId();

    assertRefused(timetable, "nope", MONDAY_3, "Няма занятие nope");
    assertRefused(timetable, partTime, MONDAY_3, "Задочните занятия не се местят ръчно");
    assertRefused(timetable, asked.getId(), new Timeslot(DayOfWeek.MONDAY, 99), "Няма начален час");
    assertRefused(timetable, asked.getId(), new Timeslot(DayOfWeek.MONDAY, 2), "R1");
  }

  private static void assertRefused(Timetable timetable, String id, Timeslot slot, String reason) {
    assertThatThrownBy(() -> LessonRooms.at(timetable, id, slot))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining(reason);
  }
}
