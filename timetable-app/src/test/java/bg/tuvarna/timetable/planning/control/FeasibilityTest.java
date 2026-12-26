package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.SEMINAR;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.FeasibilityFinding;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.util.ArrayList;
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
    assertThat(findings.getFirst().message())
        .isEqualTo("R6: " + A + " – 32 ч. в седмица 3, а най-много 30 (5 дни × 6 ч.)");
  }

  @Test
  void the_first_peak_week_is_named_once() {
    List<LessonSpec> lessons = new ArrayList<>(fullTerm(32, lesson().groups(A)));

    assertThat(r6(lessons))
        .extracting(FeasibilityFinding::message)
        .containsExactly("R6: " + A + " – 32 ч. в седмица 1, а най-много 30 (5 дни × 6 ч.)");
  }

  @Test
  void a_programme_with_its_own_daily_limit_may_have_five_times_that_limit() {
    DailyHoursLimits limits =
        new DailyHoursLimits(
            6, List.of(new DailyHoursLimits.Limit("Софтуерни и интернет технологии", 1, 7)));
    List<LessonSpec> lessons = fullTerm(34, lesson().groups(A));
    assertThat(Feasibility.check(lessons, ROOMS, limits)).isEmpty();

    List<LessonSpec> more = fullTerm(36, lesson().groups(A));
    assertThat(Feasibility.check(more, ROOMS, limits))
        .extracting(FeasibilityFinding::message)
        .containsExactly("R6: " + A + " – 36 ч. в седмица 1, а най-много 35 (5 дни × 7 ч.)");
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
            "R6: " + A + " – 32 ч. в седмица 1, а най-много 30 (5 дни × 6 ч.)",
            "R6: " + B + " – 32 ч. в седмица 1, а най-много 30 (5 дни × 6 ч.)");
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
        .containsExactly("R6: " + A + " – 32 ч. в седмица 2, а най-много 30 (5 дни × 6 ч.)");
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
