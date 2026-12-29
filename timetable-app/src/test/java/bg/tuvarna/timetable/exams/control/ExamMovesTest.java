package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.exams.control.ExamMother.HALL;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL_2;
import static bg.tuvarna.timetable.exams.control.ExamMother.LAB;
import static bg.tuvarna.timetable.exams.control.ExamMother.MONDAY;
import static bg.tuvarna.timetable.exams.control.ExamMother.exam;
import static bg.tuvarna.timetable.exams.control.ExamMother.fullTime;
import static bg.tuvarna.timetable.exams.control.ExamMother.slot;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.exams.control.ExamMoves.Agreed;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamMove;
import bg.tuvarna.timetable.exams.entity.ExamPlaces;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/** Moving one exam by hand (F2, F8): what moves with it and what is refused. */
class ExamMovesTest {

  private static final Agreed NONE = new Agreed(Set.of(), Set.of());

  /** In the catalog, but no exam of {@link ExamMother} may take it. */
  private static final Room GYM = new Room("Зала", RoomType.SEMINAR_ROOM, 9, true, true, null);

  private final Exam single = exam("A").at(0, 9).in(HALL).build();
  private final Exam partOne = exam("S1").sitting("S").at(1, 9).in(HALL).build();
  private final Exam partTwo = exam("S2").sitting("S").hours(4).at(1, 9).in(HALL_2).build();
  private final Exam partOpen = exam("S3").sitting("S").at(1, 9).in(LAB).build();
  private final ExamSchedule schedule = schedule(single, partOne, partTwo, partOpen);

  ExamMovesTest() {
    partOpen.place(null, null, false);
  }

  private static ExamSchedule schedule(Exam... exams) {
    return new ExamSchedule(
        fullTime(4, 1),
        List.of(slot(0, 9), slot(0, 13), slot(1, 9), slot(1, 13), slot(2, 9), slot(2, 17)),
        List.of(HALL, HALL_2, LAB, GYM),
        List.of(exams),
        ExamSolveFixtures.defaultWeights().overrides());
  }

  private static ExamMove to(String exam, int day, int hour, @Nullable String room) {
    return new ExamMove(exam, MONDAY.plusDays(day), LocalTime.of(hour, 0), room, 0);
  }

  private static ExamMove room(String exam, String room) {
    return new ExamMove(exam, null, null, room, 0);
  }

  private void apply(ExamMove move) {
    ExamMoves.apply(schedule, move, NONE, Set.of());
  }

  private void refused(ExamMove move, Agreed agreed, Set<LocalDate> closed, String... named) {
    refused(schedule, move, agreed, closed, named);
  }

  /** The move is refused with these words, and every exam stays where it is. */
  private static void refused(
      ExamSchedule schedule, ExamMove move, Agreed agreed, Set<LocalDate> closed, String... named) {
    List<String> before = places(schedule);
    assertThatThrownBy(() -> ExamMoves.apply(schedule, move, agreed, closed))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContainingAll(named);
    assertThat(places(schedule)).isEqualTo(before);
  }

  private static List<String> places(ExamSchedule schedule) {
    return schedule.getExams().stream()
        .map(e -> e.getId() + " " + e.getSlot() + " " + e.getRoom())
        .toList();
  }

  @Test
  void a_new_time_keeps_the_room_and_every_other_exam() {
    apply(to("A", 2, 9, null));

    assertThat(single.getSlot()).isEqualTo(slot(2, 9));
    assertThat(single.getRoom()).isEqualTo(HALL);
    assertThat(partOne.getSlot()).isEqualTo(slot(1, 9));
    assertThat(partTwo.getSlot()).isEqualTo(slot(1, 9));
  }

  @Test
  void a_new_room_keeps_the_time_and_changes_only_the_named_exam_of_a_sitting() {
    apply(room("S1", LAB.id()));

    assertThat(partOne.getSlot()).isEqualTo(slot(1, 9));
    assertThat(partOne.getRoom()).isEqualTo(LAB);
    assertThat(partTwo.getRoom()).isEqualTo(HALL_2);
  }

  @Test
  void a_new_time_moves_the_placed_exams_of_the_sitting_each_in_its_own_room() {
    apply(to("S1", 2, 9, LAB.id()));

    assertThat(partOne.getSlot()).isEqualTo(slot(2, 9));
    assertThat(partOne.getRoom()).isEqualTo(LAB);
    assertThat(partTwo.getSlot()).isEqualTo(slot(2, 9));
    assertThat(partTwo.getRoom()).isEqualTo(HALL_2);
    assertThat(partOpen.getSlot()).isNull();
    assertThat(partOpen.getRoom()).isNull();
    assertThat(single.getSlot()).isEqualTo(slot(0, 9));
  }

  @Test
  void an_unplaced_exam_needs_a_time_and_a_room() {
    refused(room("S3", LAB.id()), NONE, Set.of(), "S3", "посочете дата и начален час");
    refused(to("S3", 1, 9, null), NONE, Set.of(), "S3", "посочете зала");

    apply(to("S3", 1, 9, LAB.id()));

    assertThat(partOpen.getSlot()).isEqualTo(slot(1, 9));
    assertThat(partOpen.getRoom()).isEqualTo(LAB);
  }

  @Test
  void unknown_exams_rooms_and_times_are_refused() {
    refused(room("X", LAB.id()), NONE, Set.of(), "Няма изпит X");
    refused(room("A", "999"), NONE, Set.of(), "Няма зала", "999");
    refused(room("A", GYM.id()), NONE, Set.of(), "Зала", "не отговаря");
    refused(to("A", 3, 9, null), NONE, Set.of(), "14.01.2027 г.", "E1");
    refused(to("A", 0, 10, null), NONE, Set.of(), "11.01.2027 г.", "10:00");
  }

  @Test
  void a_move_that_changes_nothing_is_refused() {
    refused(to("A", 0, 9, null), NONE, Set.of(), "няма промяна");
    refused(to("A", 0, 9, HALL.id()), NONE, Set.of(), "няма промяна");
    refused(room("A", HALL.id()), NONE, Set.of(), "няма промяна");
  }

  @Test
  void a_time_from_which_an_exam_of_the_sitting_ends_after_20_is_refused() {
    // S1 alone would end at 18:45, S2 with its four hours at 20:45.
    refused(to("S1", 2, 17, null), NONE, Set.of(), "S2", "20:00", "17:00");

    apply(to("A", 2, 17, null));
    assertThat(single.getSlot()).isEqualTo(slot(2, 17));
  }

  @Test
  void an_exam_may_end_exactly_at_20() {
    // Four academic hours take 225 minutes.
    Exam exact = exam("E").hours(4).at(0, 9).build();
    var latest = new ExamSlot(MONDAY, LocalTime.of(16, 15), 0);
    ExamSchedule own =
        new ExamSchedule(
            fullTime(4, 1),
            List.of(slot(0, 9), latest),
            List.of(HALL),
            List.of(exact),
            ExamSolveFixtures.defaultWeights().overrides());

    ExamMoves.apply(own, new ExamMove("E", MONDAY, LocalTime.of(16, 15), null, 0), NONE, Set.of());

    assertThat(exact.getSlot()).isEqualTo(latest);
  }

  @Test
  void a_new_date_that_is_non_teaching_is_refused_but_not_the_present_one() {
    Set<LocalDate> closed = Set.of(MONDAY, MONDAY.plusDays(2));
    refused(to("A", 2, 9, null), NONE, closed, "13.01.2027 г.", "неучебен");

    ExamMoves.apply(schedule, to("A", 0, 13, null), NONE, closed);
    ExamMoves.apply(schedule, room("A", HALL_2.id()), NONE, closed);

    assertThat(single.getSlot()).isEqualTo(slot(0, 13));
    assertThat(single.getRoom()).isEqualTo(HALL_2);
    refused(to("S3", 2, 9, LAB.id()), NONE, closed, "13.01.2027 г.");
  }

  @Test
  void an_agreed_slot_with_a_room_keeps_both() {
    Agreed agreed = new Agreed(Set.of("A"), Set.of("A"));
    refused(to("A", 2, 9, null), agreed, Set.of(), "A", "E10");
    refused(room("A", HALL_2.id()), agreed, Set.of(), "A", "E10");
  }

  @Test
  void an_agreed_slot_without_a_room_leaves_the_room_open() {
    Agreed agreed = new Agreed(Set.of("A"), Set.of());
    refused(to("A", 2, 9, null), agreed, Set.of(), "A", "E10");

    ExamMoves.apply(schedule, to("A", 0, 9, HALL_2.id()), agreed, Set.of());

    assertThat(single.getSlot()).isEqualTo(slot(0, 9));
    assertThat(single.getRoom()).isEqualTo(HALL_2);
  }

  @Test
  void an_agreed_slot_holds_the_whole_sitting() {
    Agreed agreed = new Agreed(Set.of("S2"), Set.of("S2"));
    refused(to("S1", 2, 9, null), agreed, Set.of(), "S2", "E10");
    refused(to("S3", 2, 9, LAB.id()), agreed, Set.of(), "S2", "E10");

    // The other parts may change their room, and an unplaced one may join at the agreed time.
    ExamMoves.apply(schedule, room("S1", LAB.id()), agreed, Set.of());
    ExamMoves.apply(schedule, to("S3", 1, 9, HALL.id()), agreed, Set.of());

    assertThat(partOne.getRoom()).isEqualTo(LAB);
    assertThat(partOpen.getSlot()).isEqualTo(slot(1, 9));
  }

  @Test
  void the_agreed_slots_come_from_the_session_document() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    ExamSessionInput.ExamInput fixed =
        input.exams().stream().filter(e -> e.fixed() != null).findFirst().orElseThrow();
    assertThat(Agreed.of(input)).isEqualTo(new Agreed(Set.of(fixed.id()), Set.of(fixed.id())));

    ExamSessionInput open =
        new ExamSessionInput(
            true,
            input.session(),
            List.of(),
            List.of(
                new ExamSessionInput.ExamInput(
                    "open",
                    "Мрежи",
                    fixed.groups(),
                    fixed.examiners(),
                    30,
                    null,
                    null,
                    null,
                    null,
                    null,
                    new ExamSessionInput.FixedSlot(MONDAY, LocalTime.of(9, 0), null),
                    null,
                    null)));
    assertThat(Agreed.of(open)).isEqualTo(new Agreed(Set.of("open"), Set.of()));
  }

  @Test
  void a_move_names_a_date_with_a_start_time_or_a_room() {
    LocalTime nine = LocalTime.of(9, 0);
    assertThatThrownBy(() -> new ExamMove("A", MONDAY, null, "101 Е", 0))
        .hasMessageContaining("заедно");
    assertThatThrownBy(() -> new ExamMove("A", null, nine, null, 0)).hasMessageContaining("заедно");
    assertThatThrownBy(() -> new ExamMove("A", null, null, null, 0))
        .hasMessageContaining("Посочете");
  }

  @Test
  void a_closed_room_and_a_sports_hall_are_refused() {
    Room closed = new Room("103 Е", RoomType.LECTURE_HALL, 100, true, true, null, true);
    Room sports = new Room("Спортна", RoomType.SPORTS_HALL, 100, true, true, null);
    ExamSchedule read =
        new ExamSchedule(
            fullTime(4, 1),
            List.of(slot(0, 9)),
            List.of(HALL, closed, sports),
            List.of(single),
            ExamSolveFixtures.defaultWeights().overrides());

    assertThatThrownBy(() -> ExamMoves.requireRoom(read, single, "103 Е", NONE))
        .hasMessage("Зала 103 Е е затворена");
    assertThatThrownBy(() -> ExamMoves.requireRoom(read, single, "Спортна", NONE))
        .hasMessage("Няма зала за изпити Спортна");
  }

  // ---------------------------------------------------------------- where an exam may go (#869)

  private ExamPlaces places(String exam, Agreed agreed, LocalDate... closed) {
    return ExamMoves.places(schedule, exam, agreed, Set.of(closed));
  }

  private static List<ExamSlot> times(ExamPlaces places) {
    return places.days().stream()
        .flatMap(day ->
            day.starts().stream()
                .map(start ->
                    slot((int) (day.date().toEpochDay() - MONDAY.toEpochDay()), start.getHour())))
        .toList();
  }

  @Test
  void a_single_exam_may_take_every_time_and_candidate_room() {
    ExamPlaces places = places("A", NONE);

    assertThat(places.days())
        .containsExactly(
            new ExamPlaces.Day(MONDAY, List.of(LocalTime.of(9, 0), LocalTime.of(13, 0))),
            new ExamPlaces.Day(
                MONDAY.plusDays(1), List.of(LocalTime.of(9, 0), LocalTime.of(13, 0))),
            new ExamPlaces.Day(
                MONDAY.plusDays(2), List.of(LocalTime.of(9, 0), LocalTime.of(17, 0))));
    assertThat(places.rooms()).containsExactly(HALL, HALL_2, LAB);
    assertThat(places.timeRefusal()).isNull();
    assertThat(places.roomRefusal()).isNull();
    assertThat(places.movedTogether()).isEmpty();
  }

  @Test
  void the_longest_placed_exam_of_a_sitting_limits_the_times_of_all() {
    ExamPlaces places = places("S1", NONE);

    // S1 alone could start at 17:00 on the third day, S2 with its four hours could not.
    assertThat(times(places))
        .containsExactly(slot(0, 9), slot(0, 13), slot(1, 9), slot(1, 13), slot(2, 9));
    assertThat(places.movedTogether()).containsExactly(partTwo);
    assertThat(places("S2", NONE).movedTogether()).containsExactly(partOne);
  }

  @Test
  void an_agreed_slot_with_a_room_leaves_no_place_and_names_the_rule() {
    ExamPlaces places = places("A", new Agreed(Set.of("A"), Set.of("A")));

    assertThat(places.days()).isEmpty();
    assertThat(places.rooms()).isEmpty();
    assertThat(places.timeRefusal())
        .isEqualTo("Изпит A има уговорени дата и час и не се мести (E10)");
    assertThat(places.roomRefusal()).isEqualTo("Изпит A има уговорена зала и тя не се сменя (E10)");
  }

  @Test
  void an_agreed_slot_without_a_room_still_offers_the_rooms() {
    ExamPlaces places = places("A", new Agreed(Set.of("A"), Set.of()));

    assertThat(places.days()).isEmpty();
    assertThat(places.timeRefusal()).contains("A", "E10");
    assertThat(places.rooms()).containsExactly(HALL, HALL_2, LAB);
    assertThat(places.roomRefusal()).isNull();
  }

  @Test
  void an_agreed_exam_of_the_sitting_fixes_the_time_of_the_others() {
    ExamPlaces places = places("S1", new Agreed(Set.of("S2"), Set.of("S2")));

    assertThat(places.days()).isEmpty();
    assertThat(places.timeRefusal()).contains("S2", "E10");
    assertThat(places.rooms()).isNotEmpty();
    assertThat(places.roomRefusal()).isNull();
    assertThat(places("S2", new Agreed(Set.of("S1", "S2"), Set.of())).timeRefusal())
        .as("its own agreed time comes first")
        .startsWith("Изпит S2 ");
  }

  @Test
  void a_non_teaching_day_is_offered_only_when_the_exam_is_on_it() {
    ExamPlaces places = places("A", NONE, MONDAY, MONDAY.plusDays(2));

    assertThat(times(places)).containsExactly(slot(0, 9), slot(0, 13), slot(1, 9), slot(1, 13));
    assertThat(times(places("S3", NONE, MONDAY, MONDAY.plusDays(2))))
        .containsExactly(slot(1, 9), slot(1, 13));
  }

  @Test
  void an_unplaced_exam_gets_its_times_and_rooms() {
    ExamPlaces places = places("S3", NONE);

    assertThat(times(places)).hasSize(5);
    assertThat(places.rooms()).isNotEmpty();
    assertThat(places.movedTogether()).containsExactly(partOne, partTwo);
  }

  @Test
  void an_unplaced_exam_may_join_its_sitting_at_the_agreed_time() {
    Agreed agreed = new Agreed(Set.of("S2"), Set.of("S2"));
    ExamPlaces places = places("S3", agreed);

    assertThat(times(places)).containsExactly(slot(1, 9));
    assertThat(places.timeRefusal()).isNull();
    assertThat(places("S3", agreed, MONDAY.plusDays(1)).timeRefusal()).contains("S2", "E10");
  }

  @Test
  void a_present_time_without_another_one_is_no_agreed_time() {
    ExamSchedule own =
        new ExamSchedule(
            fullTime(4, 1),
            List.of(slot(0, 9)),
            List.of(LAB, HALL_2, HALL),
            List.of(single),
            ExamSolveFixtures.defaultWeights().overrides());

    ExamPlaces places = ExamMoves.places(own, "A", NONE, Set.of());

    assertThat(times(places)).containsExactly(slot(0, 9));
    assertThat(places.timeRefusal()).isNull();
    assertThat(places.rooms()).as("sorted by id").containsExactly(HALL, HALL_2, LAB);
  }

  @Test
  void the_places_are_exactly_the_moves_that_are_accepted() {
    for (Exam exam : schedule.getExams()) {
      ExamPlaces places = places(exam.getId(), NONE, MONDAY);
      for (ExamSlot slot : schedule.getSlots()) {
        assertThat(
                accepted(() ->
                    ExamMoves.requireTime(
                        schedule, exam, slot.date(), slot.start(), NONE, Set.of(MONDAY))))
            .as("%s at %s", exam, slot)
            .isEqualTo(times(places).contains(slot));
      }
      for (Room room : schedule.getRooms()) {
        assertThat(accepted(() -> ExamMoves.requireRoom(schedule, exam, room.id(), NONE)))
            .as("%s in %s", exam, room)
            .isEqualTo(places.rooms().contains(room));
      }
    }
  }

  private static boolean accepted(Runnable check) {
    try {
      check.run();
      return true;
    } catch (IllegalArgumentException refused) {
      return false;
    }
  }

  @Test
  void the_places_of_an_unknown_exam_are_refused() {
    assertThatThrownBy(() -> places("X", NONE))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Няма изпит X");
  }
}
