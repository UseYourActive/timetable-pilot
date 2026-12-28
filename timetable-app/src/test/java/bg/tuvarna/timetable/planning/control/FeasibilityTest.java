package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.SEMINAR;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.FeasibilityFinding;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Impossible input found before solving (R6 weekly load, R12 no fitting room). */
class FeasibilityTest {

  private static final List<Room> ROOMS = List.of(HALL, HALL_2, LAB, SEMINAR);
  private static final Room DARK_LAB =
      new Room("410 ТВ", RoomType.COMPUTER_LAB, 40, false, false, "СИТ");

  /** Full-term classes of 2 hours for the group, {@code hours} in all. */
  private static List<LessonSpec> fullTerm(int hours, LessonMother template) {
    List<LessonSpec> specs = new ArrayList<>();
    for (int i = 0; i < hours / 2; i++) {
      specs.add(template.hours(2).weeks(WeekSet.fullTerm()).spec());
    }
    return specs;
  }

  private static List<FeasibilityFinding> r6(List<LessonSpec> lessons) {
    return Feasibility.check(lessons, ROOMS).stream().filter(f -> f.rule().equals("R6")).toList();
  }

  @Test
  void a_subgroup_over_the_limit_in_one_week_gives_one_finding_with_its_peak_week() {
    List<LessonSpec> lessons = new ArrayList<>(fullTerm(30, lesson().groups(A)));
    lessons.add(lesson().groups(A).hours(2).weeks(WeekSet.range(3, 3)).spec());

    List<FeasibilityFinding> findings = r6(lessons);

    assertThat(findings).hasSize(1);
    assertThat(findings.getFirst().message()).isEqualTo(overload(A, 32, 3, "16 × 2 ч.", 6, 2, 8));
  }

  @Test
  void the_first_peak_week_is_named_once() {
    List<LessonSpec> lessons = new ArrayList<>(fullTerm(32, lesson().groups(A)));

    assertThat(r6(lessons))
        .extracting(FeasibilityFinding::message)
        .containsExactly(overload(A, 32, 1, "16 × 2 ч.", 6, 2, 8));
  }

  /** The R6 message, word for word. */
  private static String overload(
      StudentGroup group, int hours, int week, String classes, int limit, int excess, int lowest) {
    return ("R6: %s – %d ч. в седмица %d (занятия: %s) не се побират в 5 дни × %d ч.: поне %d ч. над"
            + " границата; най-ниската възможна граница е %d ч. на ден")
        .formatted(group, hours, week, classes, limit, excess, lowest);
  }

  /** {@code count} full-term classes of {@code hours} for subgroup A. */
  private static List<LessonSpec> classes(int count, int hours) {
    return Collections.nCopies(
        count, lesson().groups(A).hours(hours).weeks(WeekSet.fullTerm()).spec());
  }

  /** The R6 messages when subgroup A has its own daily limit. */
  private static List<String> r6WithLimit(int limit, List<LessonSpec> lessons) {
    DailyHoursLimits limits =
        new DailyHoursLimits(6, List.of(new DailyHoursLimits.Limit(A.specialty(), 1, limit)));
    return Feasibility.check(lessons, ROOMS, limits).stream()
        .filter(f -> f.rule().equals("R6"))
        .map(FeasibilityFinding::message)
        .toList();
  }

  @Test
  void sixteen_classes_of_two_hours_need_a_limit_of_eight() {
    assertThat(r6WithLimit(7, classes(16, 2)))
        .containsExactly(overload(A, 32, 1, "16 × 2 ч.", 7, 1, 8));
    assertThat(r6WithLimit(8, classes(16, 2))).isEmpty();
  }

  @Test
  void eleven_classes_of_three_hours_need_a_limit_of_nine() {
    assertThat(r6WithLimit(7, classes(11, 3)))
        .containsExactly(overload(A, 33, 1, "11 × 3 ч.", 7, 2, 9));
    assertThat(r6WithLimit(8, classes(11, 3)))
        .containsExactly(overload(A, 33, 1, "11 × 3 ч.", 8, 1, 9));
    assertThat(r6WithLimit(9, classes(11, 3))).isEmpty();
  }

  @Test
  void classes_of_two_and_three_hours_are_mixed_in_the_best_way() {
    // 5 days of 2 + 2 + 3 hours fill a limit of 7 exactly
    List<LessonSpec> lessons = new ArrayList<>(classes(10, 2));
    lessons.addAll(classes(5, 3));
    assertThat(r6WithLimit(7, lessons)).isEmpty();

    // 34 hours are below 5 x 7, but a day of 7 hours needs two classes of 2 hours
    List<LessonSpec> impossible = new ArrayList<>(classes(5, 2));
    impossible.addAll(classes(8, 3));
    assertThat(r6WithLimit(7, impossible))
        .containsExactly(overload(A, 34, 1, "5 × 2 ч. + 8 × 3 ч.", 7, 1, 8));
  }

  @Test
  void a_subgroup_above_five_times_its_limit_gets_one_finding() {
    assertThat(r6WithLimit(7, classes(18, 2)))
        .containsExactly(overload(A, 36, 1, "18 × 2 ч.", 7, 3, 8));
  }

  @Test
  void the_lowest_limit_works_in_every_week_and_not_only_in_the_named_one() {
    // Odd weeks: 18 classes of 2 hours, 6 hours above. Even weeks: one of 9 hours, 3 above.
    List<LessonSpec> lessons = new ArrayList<>();
    for (int i = 0; i < 18; i++) {
      lessons.add(lesson().groups(A).hours(2).weeks(WeekSet.fullTerm().oddWeeks()).spec());
    }
    lessons.add(lesson().groups(A).hours(9).weeks(WeekSet.fullTerm().evenWeeks()).spec());

    assertThat(r6(lessons))
        .extracting(FeasibilityFinding::message)
        .containsExactly(overload(A, 36, 1, "18 × 2 ч.", 6, 6, 9));
  }

  @Test
  void an_overload_far_beyond_the_grid_is_still_found_quickly() {
    List<LessonSpec> lessons = new ArrayList<>(classes(40, 2));
    lessons.addAll(classes(20, 3));

    assertTimeoutPreemptively(
        Duration.ofSeconds(20),
        () ->
            assertThat(r6(lessons))
                .extracting(FeasibilityFinding::message)
                .containsExactly(overload(A, 140, 1, "40 × 2 ч. + 20 × 3 ч.", 6, 110, 28)));
  }

  @Test
  void the_whole_university_keeps_the_delivered_limits_but_not_seven_hours() throws IOException {
    PerfokartaExport export =
        Fixtures.mapper()
            .readValue(
                Fixtures.locateFile("data/umo/zimen-export.json").toFile(), PerfokartaExport.class);
    List<LessonSpec> lessons =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(export).lessons();

    assertThat(wholeUniversity(lessons, null)).isEmpty();
    assertThat(
            wholeUniversity(
                lessons,
                "ЕОК;1;7,ИКТ;1;7,Изкуствен интелект;1;7,Корабоводене;4;7,"
                    + "Топлотехника и инвестиционно проектиране;1;7"))
        .hasSize(12)
        .filteredOn(m -> m.contains("най-ниската възможна граница е 9 ч."))
        .hasSize(4)
        .allMatch(m -> m.startsWith("R6: Корабоводене 4к."));
  }

  private static List<String> wholeUniversity(List<LessonSpec> lessons, String limits) {
    return Feasibility.check(lessons, Fixtures.rooms(), SampleSolveRun.dailyHoursLimits(limits))
        .stream()
        .filter(f -> f.rule().equals("R6"))
        .map(FeasibilityFinding::message)
        .toList();
  }

  @Test
  void exactly_thirty_hours_is_allowed() {
    assertThat(r6(fullTerm(30, lesson().groups(A)))).isEmpty();
  }

  @Test
  void a_union_lecture_counts_for_every_listed_subgroup() {
    List<LessonSpec> lessons = new ArrayList<>(fullTerm(30, lesson().groups(A, B)));
    lessons.add(lesson().groups(A, B).hours(2).spec());

    assertThat(r6(lessons))
        .extracting(FeasibilityFinding::message)
        .containsExactly(
            overload(A, 32, 1, "16 × 2 ч.", 6, 2, 8), overload(B, 32, 1, "16 × 2 ч.", 6, 2, 8));
  }

  @Test
  void odd_and_even_week_classes_count_only_in_their_own_weeks() {
    List<LessonSpec> lessons = new ArrayList<>(fullTerm(26, lesson().groups(A)));
    lessons.add(lesson().groups(A).hours(4).weeks(WeekSet.fullTerm().oddWeeks()).spec());
    lessons.add(lesson().groups(A).hours(4).weeks(WeekSet.fullTerm().evenWeeks()).spec());

    assertThat(r6(lessons)).isEmpty();

    lessons.add(lesson().groups(A).hours(2).weeks(WeekSet.fullTerm().evenWeeks()).spec());
    assertThat(r6(lessons))
        .extracting(FeasibilityFinding::message)
        .containsExactly(overload(A, 32, 2, "14 × 2 ч. + 1 × 4 ч.", 6, 2, 8));
  }

  @Test
  void a_class_larger_than_every_room_of_its_type_names_the_largest_capacity() {
    LessonSpec big =
        lesson().subject("Математика").requires(RoomType.LECTURE_HALL).students(200).spec();

    List<FeasibilityFinding> findings = Feasibility.check(List.of(big), ROOMS);

    assertThat(findings).hasSize(1);
    assertThat(findings.getFirst().rule()).isEqualTo("R12");
    assertThat(findings.getFirst().message())
        .startsWith("R12: няма зала за Математика (л., ДОЦ ПЪРВИ ПРЕПОДАВАТЕЛ, " + A + "): ")
        .contains("тип LECTURE_HALL", "≥ 200 места", "най-голямата има 150 места");
  }

  @Test
  void a_projector_need_no_room_of_the_type_and_size_meets_is_named() {
    LessonSpec spec =
        lesson().subject("Мрежи").requires(RoomType.SEMINAR_ROOM).projector(true).spec();

    assertThat(Feasibility.check(List.of(spec), ROOMS))
        .singleElement()
        .extracting(FeasibilityFinding::message)
        .asString()
        .contains("Мрежи", "тип SEMINAR_ROOM", "проектор")
        .doesNotContain("най-голямата");
  }

  @Test
  void a_pc_need_no_room_of_the_type_and_size_meets_is_named() {
    LessonSpec spec =
        lesson().subject("Бази данни").requires(RoomType.COMPUTER_LAB).students(35).pc(true).spec();

    assertThat(Feasibility.check(List.of(spec), List.of(LAB, DARK_LAB)))
        .singleElement()
        .extracting(FeasibilityFinding::message)
        .asString()
        .contains("Бази данни", "тип COMPUTER_LAB", "≥ 35 места", "компютър");
  }

  @Test
  void named_rooms_that_are_all_too_small_are_named() {
    LessonSpec spec = lesson().subject("ООП").allowedRooms("408 ТВ", "105 ТВ").students(80).spec();

    assertThat(Feasibility.check(List.of(spec), ROOMS))
        .singleElement()
        .extracting(FeasibilityFinding::message)
        .asString()
        .contains("ООП", "зали 105 ТВ, 408 ТВ", "≥ 80 места", "най-голямата има 60 места");
  }

  @Test
  void named_rooms_of_the_wrong_kind_are_named() {
    LessonSpec spec =
        lesson().subject("ООП").requires(RoomType.COMPUTER_LAB).allowedRooms("608 Е").spec();

    assertThat(Feasibility.check(List.of(spec), ROOMS))
        .singleElement()
        .extracting(FeasibilityFinding::message)
        .asString()
        .contains("ООП", "зали 608 Е", "тип COMPUTER_LAB", "няма такава зала");
  }

  @Test
  void room_findings_keep_the_order_of_the_lessons() {
    LessonSpec first = lesson().subject("Първа").requires(RoomType.SPORTS_HALL).spec();
    LessonSpec second =
        lesson().subject("Втора").requires(RoomType.LECTURE_HALL).students(999).spec();

    assertThat(Feasibility.check(List.of(first, second), ROOMS))
        .extracting(FeasibilityFinding::message)
        .satisfiesExactly(
            m -> assertThat(m).contains("Първа", "няма зала от този тип"),
            m -> assertThat(m).contains("Втора"));
  }

  @Test
  void a_class_with_an_accepting_room_gives_no_finding() {
    LessonSpec spec = lesson().requires(RoomType.LECTURE_HALL).students(120).projector(true).spec();

    assertThat(Feasibility.check(List.of(spec), ROOMS)).isEmpty();
  }

  @Test
  void no_classes_give_no_findings() {
    assertThat(Feasibility.check(List.of(), ROOMS)).isEmpty();
  }
}
