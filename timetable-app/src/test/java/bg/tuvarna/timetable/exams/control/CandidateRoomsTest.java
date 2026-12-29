package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.planning.control.FixedRooms;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** The rooms an exam may take: type, list and seats, with a fallback when nothing fits. */
class CandidateRoomsTest {

  private static final Room HALL_SMALL = room("101", RoomType.LECTURE_HALL, 40);
  private static final Room HALL_BIG = room("102", RoomType.LECTURE_HALL, 120);
  private static final Room LAB = room("201", RoomType.COMPUTER_LAB, 30);
  private static final List<Room> ROOMS = List.of(HALL_SMALL, HALL_BIG, LAB);

  private static Room room(String id, RoomType type, int capacity) {
    return new Room(id, type, capacity, true, false, null);
  }

  @Test
  void rooms_of_the_type_that_seat_everyone() {
    assertThat(ExamProblemBuilder.candidateRooms(ROOMS, RoomType.LECTURE_HALL, Set.of(), 40))
        .containsExactly(HALL_SMALL, HALL_BIG);
    assertThat(ExamProblemBuilder.candidateRooms(ROOMS, RoomType.LECTURE_HALL, Set.of(), 41))
        .containsExactly(HALL_BIG);
  }

  @Test
  void any_type_when_none_is_named() {
    assertThat(ExamProblemBuilder.candidateRooms(ROOMS, null, Set.of(), 30)).isEqualTo(ROOMS);
  }

  @Test
  void only_listed_rooms_when_a_list_is_given() {
    assertThat(ExamProblemBuilder.candidateRooms(ROOMS, null, Set.of("201", "101"), 10))
        .containsExactly(HALL_SMALL, LAB);
  }

  @Test
  void every_room_when_no_room_has_the_type_or_is_listed() {
    assertThat(ExamProblemBuilder.candidateRooms(ROOMS, RoomType.SPORTS_HALL, Set.of(), 10))
        .isEqualTo(ROOMS);
    assertThat(ExamProblemBuilder.candidateRooms(ROOMS, null, Set.of("999"), 10)).isEqualTo(ROOMS);
  }

  @Test
  void every_room_of_the_type_when_none_seats_everyone() {
    assertThat(ExamProblemBuilder.candidateRooms(ROOMS, RoomType.LECTURE_HALL, Set.of(), 500))
        .containsExactly(HALL_SMALL, HALL_BIG);
  }

  @Test
  void a_new_run_has_no_closed_room_also_when_only_closed_ones_are_listed() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    List<Room> rooms =
        Fixtures.rooms().stream()
            .map(room -> room.id().endsWith(" ТВ") ? FixedRooms.closed(room) : room)
            .toList();
    assertThat(input.exams())
        .as("an exam that lists only closed rooms")
        .anyMatch(exam ->
            exam.rooms() != null
                && !exam.rooms().isEmpty()
                && exam.rooms().stream().allMatch(id -> id.endsWith(" ТВ")));

    ExamSchedule schedule = ExamSolveFixtures.service().problem(input, rooms);

    assertThat(schedule.getRooms()).isNotEmpty().noneMatch(Room::closed);
    assertThat(schedule.getExams())
        .allSatisfy(
            exam -> assertThat(exam.getCandidateRooms()).isNotEmpty().noneMatch(Room::closed));
  }
}
