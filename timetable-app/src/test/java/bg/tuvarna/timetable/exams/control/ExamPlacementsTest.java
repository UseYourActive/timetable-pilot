package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamPlacement;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.planning.control.FixedRooms;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import java.time.LocalTime;
import java.util.List;
import java.util.function.UnaryOperator;
import org.junit.jupiter.api.Test;

/** Stored placements of an exam schedule and their way back into a fresh problem. */
class ExamPlacementsTest {

  private static ExamSchedule problem() {
    return ExamSolveFixtures.service().problem(ExamSolveFixtures.synthetic(), Fixtures.rooms());
  }

  /** The exams without an agreed place. */
  private static List<Exam> free(ExamSchedule schedule) {
    return schedule.getExams().stream().filter(exam -> !exam.isPinned()).toList();
  }

  @Test
  void only_exams_with_a_slot_and_a_room_are_stored() {
    ExamSchedule schedule = problem();
    List<Exam> free = free(schedule);
    List<ExamPlacement> agreed = ExamPlacements.of(schedule);
    Exam placed = free.get(0);
    Exam slotOnly = free.get(1);
    Exam roomOnly = free.get(2);
    ExamSlot slot = placed.getCandidateSlots().get(1);
    Room room = placed.getCandidateRooms().get(0);
    placed.place(slot, room, false);
    slotOnly.setSlot(slotOnly.getCandidateSlots().get(0));
    roomOnly.setRoom(roomOnly.getCandidateRooms().get(0));

    assertThat(ExamPlacements.of(schedule))
        .containsAll(agreed)
        .contains(new ExamPlacement(placed.getId(), slot.date(), slot.start(), room.id()))
        .hasSize(agreed.size() + 1);
  }

  @Test
  void stored_placements_put_the_exams_back_where_they_were() {
    ExamSchedule original = problem();
    for (Exam exam : free(original)) {
      exam.place(exam.getCandidateSlots().get(1), exam.getCandidateRooms().getLast(), false);
    }
    List<ExamPlacement> stored = ExamPlacements.of(original);

    ExamSchedule fresh = problem();
    ExamPlacements.apply(fresh, stored);

    assertThat(ExamPlacements.of(fresh)).isEqualTo(stored).hasSize(original.getExams().size());
  }

  @Test
  void placements_on_days_that_are_closed_today_are_put_back_too() {
    ExamSchedule original = problem();
    for (Exam exam : free(original)) {
      exam.place(exam.getCandidateSlots().get(1), exam.getCandidateRooms().getLast(), false);
    }
    List<ExamPlacement> stored = ExamPlacements.of(original);
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    ExamService closed =
        ExamCalendarTest.service(
            new AcademicCalendar(
                List.of(
                    new NonTeachingDay(
                        "Ваканция", input.session().firstDay(), input.session().lastDay()))));

    ExamSchedule toRead = closed.problemToRead(input, Fixtures.rooms());
    ExamPlacements.apply(toRead, stored);

    assertThat(ExamPlacements.of(toRead)).isEqualTo(stored).hasSize(original.getExams().size());
    assertThat(toRead.getExams()).filteredOn(Exam::isPinned).hasSize(1);
  }

  @Test
  void a_placement_outside_the_candidates_or_of_an_unknown_or_pinned_exam_is_skipped() {
    ExamSchedule schedule = problem();
    List<Exam> free = free(schedule);
    Exam pinned = free.get(0);
    Exam wrongTime = free.get(1);
    Exam wrongRoom = free.get(2);
    Exam wrongDay = free.get(3);
    ExamSlot agreed = pinned.getCandidateSlots().get(0);
    pinned.place(agreed, pinned.getCandidateRooms().get(0), true);
    ExamSlot slot = wrongTime.getCandidateSlots().get(0);
    String room = wrongTime.getCandidateRooms().get(0).id();

    ExamPlacements.apply(
        schedule,
        List.of(
            new ExamPlacement("no-such-exam", slot.date(), slot.start(), room),
            new ExamPlacement(
                pinned.getId(),
                pinned.getCandidateSlots().get(1).date(),
                pinned.getCandidateSlots().get(1).start(),
                pinned.getCandidateRooms().getLast().id()),
            new ExamPlacement(wrongTime.getId(), slot.date(), LocalTime.of(3, 0), room),
            new ExamPlacement(
                wrongRoom.getId(),
                wrongRoom.getCandidateSlots().get(0).date(),
                wrongRoom.getCandidateSlots().get(0).start(),
                "no-such-room"),
            new ExamPlacement(
                wrongDay.getId(),
                slot.date().minusYears(1),
                slot.start(),
                wrongDay.getCandidateRooms().get(0).id())));

    assertThat(pinned.getSlot()).isEqualTo(agreed);
    assertThat(pinned.getRoom()).isEqualTo(pinned.getCandidateRooms().get(0));
    assertThat(pinned.isPinned()).isTrue();
    assertThat(List.of(wrongTime, wrongRoom, wrongDay))
        .allMatch(e -> e.getSlot() == null && e.getRoom() == null);
  }

  @Test
  void a_placed_exam_is_not_pinned() {
    ExamSchedule schedule = problem();
    Exam exam = free(schedule).get(0);
    ExamSlot slot = exam.getCandidateSlots().get(0);

    ExamPlacements.apply(
        schedule,
        List.of(
            new ExamPlacement(
                exam.getId(), slot.date(), slot.start(), exam.getCandidateRooms().get(0).id())));

    assertThat(exam.getSlot()).isEqualTo(slot);
    assertThat(exam.isPinned()).isFalse();
  }

  @Test
  void exams_in_time_order_put_unplaced_ones_last() {
    ExamSchedule schedule = problem();
    for (Exam exam : free(schedule)) {
      exam.place(null, null, false);
    }
    for (Exam exam : schedule.getExams()) {
      if (exam.isPinned()) {
        exam.place(null, null, false);
      }
    }
    List<Exam> exams = schedule.getExams();
    Exam late = exams.get(0);
    Exam early = exams.get(1);
    late.place(late.getCandidateSlots().getLast(), late.getCandidateRooms().get(0), false);
    early.place(early.getCandidateSlots().get(0), early.getCandidateRooms().get(0), false);

    List<Exam> ordered = ExamPlacements.byTime(schedule);

    assertThat(ordered.subList(0, 2)).containsExactly(early, late);
    List<String> rest = ordered.subList(2, ordered.size()).stream().map(Exam::getId).toList();
    assertThat(rest).isSorted().hasSize(exams.size() - 2);
  }

  @Test
  void exams_are_read_in_rooms_that_were_closed_made_smaller_or_got_another_type() {
    ExamSchedule original = problem();
    for (Exam exam : free(original)) {
      exam.place(exam.getCandidateSlots().get(1), exam.getCandidateRooms().getLast(), false);
    }
    List<ExamPlacement> stored = ExamPlacements.of(original);
    List<UnaryOperator<Room>> changes =
        List.of(
            FixedRooms::closed,
            r -> new Room(r.id(), r.type(), 1, r.hasProjector(), r.hasPc(), r.department()),
            r ->
                new Room(
                    r.id(), RoomType.SPORTS_HALL, r.capacity(), false, false, r.department()));

    for (UnaryOperator<Room> change : changes) {
      List<Room> rooms = Fixtures.rooms().stream().map(change).toList();
      ExamService service = ExamSolveFixtures.service();
      ExamSchedule read = service.problemToRead(ExamSolveFixtures.synthetic(), rooms);
      ExamPlacements.apply(read, stored);

      assertThat(ExamPlacements.of(read)).isEqualTo(stored).hasSize(original.getExams().size());
      assertThat(read.getExams()).filteredOn(Exam::isPinned).hasSize(1);
      assertThat(service.explain(read)).isNotNull();
    }
  }

  @Test
  void an_exam_planned_while_its_agreed_room_was_closed_is_read_where_the_run_put_it() {
    ExamSchedule read =
        ExamSolveFixtures.service()
            .problemToRead(ExamSolveFixtures.synthetic(), Fixtures.rooms());
    Exam agreed =
        read.getExams().stream().filter(Exam::isPinned).findFirst().orElseThrow();
    ExamSlot slot = agreed.assignedSlot();
    assertThat(agreed.assignedRoom().id()).isEqualTo("517 Е");

    ExamPlacements.apply(
        read, List.of(new ExamPlacement(agreed.getId(), slot.date(), slot.start(), "608 Е")));

    assertThat(agreed.assignedRoom().id()).isEqualTo("608 Е");
    assertThat(agreed.assignedSlot()).isEqualTo(slot);
    assertThat(agreed.isPinned()).isTrue();
  }
}
