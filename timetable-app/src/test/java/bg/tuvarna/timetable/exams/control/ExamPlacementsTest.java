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
                new Room(r.id(), RoomType.SPORTS_HALL, r.capacity(), false, false, r.department()));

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
        ExamSolveFixtures.service().problemToRead(ExamSolveFixtures.synthetic(), Fixtures.rooms());
    Exam agreed = read.getExams().stream().filter(Exam::isPinned).findFirst().orElseThrow();
    ExamSlot slot = agreed.assignedSlot();
    assertThat(agreed.assignedRoom().id()).isEqualTo("517 Е");

    ExamPlacements.apply(
        read, List.of(new ExamPlacement(agreed.getId(), slot.date(), slot.start(), "608 Е")));

    assertThat(agreed.assignedRoom().id()).isEqualTo("608 Е");
    assertThat(agreed.assignedSlot()).isEqualTo(slot);
    assertThat(agreed.isPinned()).isTrue();
  }

  // ------------------------------------------------------------ a run from an earlier schedule

  private static final ExamSlot MONDAY_9 = ExamMother.slot(0, 9);
  private static final ExamSlot TUESDAY_9 = ExamMother.slot(1, 9);

  /** A schedule that may use Monday and Tuesday at 9:00. */
  private static ExamSchedule schedule(Exam... exams) {
    return new ExamSchedule(
        ExamMother.fullTime(4, 1),
        List.of(MONDAY_9, TUESDAY_9),
        List.of(ExamMother.HALL, ExamMother.HALL_2, ExamMother.LAB),
        List.of(exams),
        ExamSolveFixtures.defaultWeights().overrides());
  }

  /** An exam without a place that may take both slots and every room of the mother. */
  private static Exam open(String id) {
    return ExamMother.exam(id).alternatives(TUESDAY_9).build().place(null, null, false);
  }

  private static ExamPlacement placement(String id, ExamSlot slot, Room room) {
    return new ExamPlacement(id, slot.date(), slot.start(), room.id());
  }

  private static Exam byId(ExamSchedule schedule, String id) {
    return schedule.getExams().stream().filter(e -> e.getId().equals(id)).findFirst().orElseThrow();
  }

  @Test
  void an_exam_starts_at_its_old_place_when_it_may_still_take_it() {
    Exam exam = open("a");
    List<ExamSlot> slots = exam.getCandidateSlots();
    List<Room> rooms = exam.getCandidateRooms();
    ExamSchedule schedule = schedule(exam);

    ExamPlacements.startFrom(schedule, List.of(placement("a", TUESDAY_9, ExamMother.HALL_2)));

    assertThat(exam.getSlot()).isEqualTo(TUESDAY_9);
    assertThat(exam.getRoom()).isEqualTo(ExamMother.HALL_2);
    assertThat(exam.isPinned()).isFalse();
    assertThat(exam.movedFromStart()).isFalse();
    assertThat(exam.getCandidateSlots()).isEqualTo(slots);
    assertThat(exam.getCandidateRooms()).isEqualTo(rooms);
    assertThat(ExamPlacements.moved(schedule)).isZero();
  }

  @Test
  void an_exam_of_a_closed_day_starts_without_a_place_and_counts_as_moved() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    ExamSchedule original = problem();
    Exam first = free(original).getFirst();
    ExamSlot old = first.getCandidateSlots().getFirst();
    Exam later = free(original).get(1);
    ExamSlot kept =
        later.getCandidateSlots().stream()
            .filter(s -> !s.date().equals(old.date()))
            .findFirst()
            .orElseThrow();
    Room room = later.getCandidateRooms().getFirst();
    List<ExamPlacement> stored =
        List.of(
            placement(first.getId(), old, first.getCandidateRooms().getFirst()),
            placement(later.getId(), kept, room));

    ExamSchedule again =
        ExamSolveFixtures.service()
            .problem(input.closedAlsoOn(List.of(old.date())), Fixtures.rooms());
    ExamPlacements.startFrom(again, stored);

    Exam freed = byId(again, first.getId());
    assertThat(freed.getSlot()).isNull();
    assertThat(freed.getRoom()).isNull();
    assertThat(freed.movedFromStart()).isFalse();
    assertThat(freed.getCandidateSlots()).noneMatch(s -> s.date().equals(old.date()));
    // The later days have other numbers now, which is no move.
    Exam same = byId(again, later.getId());
    assertThat(same.assignedSlot().date()).isEqualTo(kept.date());
    assertThat(same.assignedSlot().start()).isEqualTo(kept.start());
    assertThat(same.assignedSlot().dayIndex()).isNotEqualTo(kept.dayIndex());
    assertThat(ExamPlacements.moved(again)).isEqualTo(1);
  }

  @Test
  void an_exam_whose_room_was_closed_got_too_small_or_another_type_starts_without_a_place() {
    ExamSchedule original = problem();
    Exam exam = free(original).getFirst();
    ExamSlot slot = exam.getCandidateSlots().getFirst();
    Room old = exam.getCandidateRooms().getFirst();
    List<UnaryOperator<Room>> changes =
        List.of(
            FixedRooms::closed,
            r -> new Room(r.id(), r.type(), 1, r.hasProjector(), r.hasPc(), r.department()),
            r ->
                new Room(
                    r.id(), RoomType.SEMINAR_ROOM, r.capacity(), false, false, r.department()));

    for (UnaryOperator<Room> change : changes) {
      List<Room> rooms =
          Fixtures.rooms().stream()
              .map(r -> r.id().equals(old.id()) ? change.apply(r) : r)
              .toList();
      ExamSchedule again =
          ExamSolveFixtures.service().problem(ExamSolveFixtures.synthetic(), rooms);
      ExamPlacements.startFrom(again, List.of(placement(exam.getId(), slot, old)));

      Exam freed = byId(again, exam.getId());
      assertThat(freed.getSlot()).isNull();
      assertThat(freed.getRoom()).isNull();
      assertThat(freed.movedFromStart()).isFalse();
      assertThat(freed.getCandidateRooms()).noneMatch(r -> r.id().equals(old.id()));
      assertThat(ExamPlacements.moved(again)).isEqualTo(1);
    }
  }

  @Test
  void a_pinned_exam_stays_at_its_agreed_place() {
    Exam pinned = ExamMother.exam("a").alternatives(TUESDAY_9).pinned().build();
    ExamSchedule schedule = schedule(pinned);

    ExamPlacements.startFrom(schedule, List.of(placement("a", TUESDAY_9, ExamMother.HALL_2)));

    assertThat(pinned.getSlot()).isEqualTo(MONDAY_9);
    assertThat(pinned.getRoom()).isEqualTo(ExamMother.HALL);
    assertThat(pinned.isPinned()).isTrue();
    assertThat(pinned.movedFromStart()).isFalse();
    assertThat(ExamPlacements.moved(schedule)).isEqualTo(1);
  }

  @Test
  void an_exam_with_only_an_agreed_slot_keeps_it_and_takes_its_old_room_when_it_may() {
    Exam withRoom = ExamMother.exam("a").in(null).build();
    Exam closedRoom = ExamMother.exam("b").in(null).build();
    Exam otherTime = ExamMother.exam("c").in(null).build();
    Room closed = new Room("999 Е", RoomType.LECTURE_HALL, 100, true, true, null);
    ExamSchedule schedule = schedule(withRoom, closedRoom, otherTime);

    ExamPlacements.startFrom(
        schedule,
        List.of(
            placement("a", MONDAY_9, ExamMother.HALL_2),
            placement("b", MONDAY_9, closed),
            placement("c", TUESDAY_9, ExamMother.LAB)));

    assertThat(schedule.getExams())
        .allMatch(e -> MONDAY_9.equals(e.getSlot()) && !e.isPinned() && !e.movedFromStart());
    assertThat(withRoom.getRoom()).isEqualTo(ExamMother.HALL_2);
    assertThat(closedRoom.getRoom()).isNull();
    assertThat(closedRoom.getCandidateRooms()).doesNotContain(closed);
    assertThat(otherTime.getRoom()).isEqualTo(ExamMother.LAB);
    closedRoom.setRoom(ExamMother.HALL);
    assertThat(closedRoom.movedFromStart()).isFalse(); // it had no start
    assertThat(ExamPlacements.moved(schedule)).isEqualTo(2); // b and c
  }

  @Test
  void only_the_part_of_a_sitting_whose_room_is_closed_starts_without_a_place() {
    Exam kept = ExamMother.exam("a1").sitting("a").build().place(null, null, false);
    Exam freed = ExamMother.exam("a2").sitting("a").build().place(null, null, false);
    Room closed = new Room("999 Е", RoomType.LECTURE_HALL, 100, true, true, null);
    ExamSchedule schedule = schedule(kept, freed);

    ExamPlacements.startFrom(
        schedule,
        List.of(placement("a1", MONDAY_9, ExamMother.HALL), placement("a2", MONDAY_9, closed)));

    assertThat(kept.getSlot()).isEqualTo(MONDAY_9);
    assertThat(kept.getRoom()).isEqualTo(ExamMother.HALL);
    assertThat(freed.getSlot()).isNull();
    assertThat(freed.getRoom()).isNull();
  }

  @Test
  void a_placement_of_an_unknown_exam_changes_nothing() {
    Exam exam = open("a");
    ExamSchedule schedule = schedule(exam);

    ExamPlacements.startFrom(schedule, List.of(placement("gone", MONDAY_9, ExamMother.HALL)));

    assertThat(exam.getSlot()).isNull();
    assertThat(exam.getRoom()).isNull();
    assertThat(ExamPlacements.moved(schedule)).isZero();
  }

  @Test
  void moved_counts_each_exam_with_another_date_hour_or_room_or_without_a_place_once() {
    Exam same = open("same");
    Exam otherSlot = open("other-slot");
    Exam otherHour =
        ExamMother.exam("other-hour")
            .alternatives(ExamMother.slot(0, 11))
            .build()
            .place(null, null, false);
    Exam otherRoom = open("other-room");
    Exam both = open("both");
    Exam noRoom = open("no-room");
    Exam noPlace = open("no-place");
    Exam notPlacedBefore = open("not-placed-before");
    ExamSchedule schedule =
        schedule(same, otherSlot, otherHour, otherRoom, both, noRoom, noPlace, notPlacedBefore);
    ExamPlacements.startFrom(
        schedule,
        schedule.getExams().stream()
            .filter(e -> e != notPlacedBefore)
            .map(e -> placement(e.getId(), MONDAY_9, ExamMother.HALL))
            .toList());
    assertThat(ExamPlacements.moved(schedule)).isZero();

    otherSlot.setSlot(TUESDAY_9);
    otherHour.setSlot(ExamMother.slot(0, 11));
    otherRoom.setRoom(ExamMother.HALL_2);
    both.place(TUESDAY_9, ExamMother.HALL_2, false);
    noRoom.setRoom(null);
    noPlace.place(null, null, false);
    notPlacedBefore.place(TUESDAY_9, ExamMother.HALL, false);

    assertThat(ExamPlacements.moved(schedule)).isEqualTo(6);
  }

  @Test
  void nothing_moved_in_a_run_that_did_not_start_from_a_schedule() {
    Exam exam = open("a");
    exam.place(TUESDAY_9, ExamMother.HALL, false);

    assertThat(ExamPlacements.moved(schedule(exam))).isZero();
  }
}
