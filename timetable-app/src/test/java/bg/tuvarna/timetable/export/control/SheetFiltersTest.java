package bg.tuvarna.timetable.export.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static java.time.DayOfWeek.TUESDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.export.entity.FilterValues;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.export.entity.SheetFilter;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.control.LessonMother;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

/**
 * The seven filters of F11 (specialty, course, study form, academic year, teacher, department,
 * faculty) and group, each alone and combined, and the values they offer.
 */
class SheetFiltersTest {

  private static final String SIT = "Софтуерни и интернет технологии";
  private static final String KST = "Компютърни системи и технологии";
  private static final String FITA = "Факултет по изчислителна техника и автоматизация";
  private static final String FPN = "Факултет по природни науки";

  private static final Teacher SIT_TEACHER =
      new Teacher("s1", "ДОЦ ИВАН СИТОВ", SIT, FITA, List.of());
  private static final Teacher KST_TEACHER =
      new Teacher("k1", "ПРОФ ПЕТЪР КСТОВ", "Компютърни науки и технологии", FITA, List.of());
  private static final Teacher MATH_TEACHER =
      new Teacher("m1", "ДОЦ МАРИЯ МАТЕВА", "Математика", FPN, List.of());

  private static final StudentGroup SIT_1 = new StudentGroup(SIT, 1, "BULGARIAN", "1", "а");
  private static final StudentGroup SIT_1_GROUP_2 = new StudentGroup(SIT, 1, "BULGARIAN", "2", "а");
  private static final StudentGroup KST_2 = new StudentGroup(KST, 2, "BULGARIAN", "1", "а");
  private static final StudentGroup SIT_3_PART_TIME =
      new StudentGroup(SIT, 3, "BULGARIAN", "1", "а");

  private static final Map<String, Teacher> TEACHERS =
      List.of(SIT_TEACHER, KST_TEACHER, MATH_TEACHER).stream()
          .collect(Collectors.toMap(Teacher::id, Function.identity()));

  private final List<Sheet> all =
      sheets(
          lesson().subject("Web програмиране").teacher(SIT_TEACHER).groups(SIT_1).at(MONDAY, 1),
          lesson().subject("Математика").teacher(MATH_TEACHER).groups(SIT_1).at(TUESDAY, 1),
          lesson().subject("Алгоритми").teacher(SIT_TEACHER).groups(SIT_1_GROUP_2).at(MONDAY, 3),
          lesson()
              .subject("Архитектури")
              .teacher(KST_TEACHER)
              .groups(KST_2)
              .academicYear("2025/2026")
              .at(MONDAY, 5),
          lesson()
              .subject("Бази от данни")
              .teacher(SIT_TEACHER)
              .groups(SIT_3_PART_TIME)
              .hours(3)
              .on(LocalDate.of(2026, 8, 31), 2),
          lesson()
              .subject("Статистика")
              .teacher(MATH_TEACHER)
              .groups(SIT_3_PART_TIME)
              .hours(3)
              .on(LocalDate.of(2026, 9, 1), 2));

  private static List<Sheet> sheets(LessonMother... specs) {
    List<Lesson> lessons = new ArrayList<>();
    for (var spec : specs) {
      lessons.add(spec.build());
    }
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, LAB),
            List.of(),
            List.copyOf(TEACHERS.values()),
            lessons,
            ConstraintWeights.defaults().overrides());
    return SheetBuilder.build(timetable, List.of());
  }

  private List<Sheet> filter(SheetFilter filter) {
    return SheetBuilder.filter(all, filter, TEACHERS);
  }

  private static SheetFilter by(
      String teacher,
      String specialty,
      Integer course,
      String group,
      String studyForm,
      String academicYear,
      String department,
      String faculty) {
    return new SheetFilter(
        teacher, specialty, course, group, null, studyForm, academicYear, department, faculty);
  }

  private static List<String> subjects(List<Sheet> sheets) {
    return sheets.stream()
        .flatMap(sheet -> sheet.entries().stream())
        .map(SheetEntry::subject)
        .sorted()
        .toList();
  }

  private static List<String> cohorts(List<Sheet> sheets) {
    return sheets.stream().map(s -> s.specialty() + " " + s.course() + " " + s.group()).toList();
  }

  @Test
  void the_fixture_has_four_sheets_one_of_them_part_time() {
    assertThat(cohorts(all))
        .containsExactlyInAnyOrder(KST + " 2 1", SIT + " 1 1", SIT + " 1 2", SIT + " 3 1");
    assertThat(all)
        .filteredOn(s -> s.course() == 3)
        .extracting(Sheet::studyForm)
        .containsOnly(Sheet.PART_TIME);
  }

  @Test
  void each_filter_alone() {
    assertThat(cohorts(filter(by(null, KST, null, null, null, null, null, null))))
        .containsExactly(KST + " 2 1");
    assertThat(cohorts(filter(by(null, null, 1, null, null, null, null, null))))
        .containsExactlyInAnyOrder(SIT + " 1 1", SIT + " 1 2");
    assertThat(cohorts(filter(by(null, null, null, "2", null, null, null, null))))
        .containsExactly(SIT + " 1 2");
    assertThat(cohorts(filter(by(null, null, null, null, "PART_TIME", null, null, null))))
        .containsExactly(SIT + " 3 1");
    assertThat(cohorts(filter(by(null, null, null, null, "FULL_TIME", null, null, null))))
        .containsExactlyInAnyOrder(KST + " 2 1", SIT + " 1 1", SIT + " 1 2");
    assertThat(cohorts(filter(by(null, null, null, null, null, "2025/2026", null, null))))
        .containsExactly(KST + " 2 1");
    assertThat(subjects(filter(by("m1", null, null, null, null, null, null, null))))
        .containsExactly("Математика", "Статистика");
    assertThat(subjects(filter(by(null, null, null, null, null, null, "Математика", null))))
        .containsExactly("Математика", "Статистика");
    assertThat(subjects(filter(by(null, null, null, null, null, null, SIT, null))))
        .containsExactly("Web програмиране", "Алгоритми", "Бази от данни");
    assertThat(subjects(filter(by(null, null, null, null, null, null, null, FITA))))
        .containsExactly("Web програмиране", "Алгоритми", "Архитектури", "Бази от данни");
    assertThat(subjects(filter(by(null, null, null, null, null, null, null, FPN))))
        .containsExactly("Математика", "Статистика");
  }

  @Test
  void department_and_faculty_narrow_a_sheet_to_the_classes_of_their_teachers() {
    List<Sheet> firstCourse = filter(by(null, null, 1, "1", null, null, null, FPN));

    assertThat(firstCourse).hasSize(1);
    assertThat(subjects(firstCourse)).containsExactly("Математика");
    assertThat(
            firstCourse.getFirst().days().stream()
                .flatMap(day -> day.rows().stream())
                .flatMap(row -> row.cells().stream())
                .filter(cell -> !cell.entries().isEmpty()))
        .hasSize(1);
  }

  @Test
  void combinations_of_filters() {
    assertThat(subjects(filter(by(null, null, 1, null, null, null, null, FITA))))
        .containsExactly("Web програмиране", "Алгоритми");
    assertThat(subjects(filter(by(null, SIT, null, null, "PART_TIME", null, SIT, null))))
        .containsExactly("Бази от данни");
    assertThat(cohorts(filter(by(null, KST, 2, "1", "FULL_TIME", "2025/2026", null, FITA))))
        .containsExactly(KST + " 2 1");
    assertThat(subjects(filter(by("s1", SIT, 1, "1", "FULL_TIME", "2026/2027", SIT, FITA))))
        .containsExactly("Web програмиране");
  }

  @Test
  void a_combination_without_results_gives_an_empty_list() {
    assertThat(filter(by(null, KST, null, null, "PART_TIME", null, null, null))).isEmpty();
    assertThat(filter(by(null, null, 2, null, null, null, "Математика", null))).isEmpty();
    assertThat(filter(by("k1", null, null, null, null, null, null, FPN))).isEmpty();
    assertThat(filter(by(null, null, null, null, null, "1999/2000", null, null))).isEmpty();
    assertThat(filter(by(null, null, null, null, null, null, "Няма такава", null))).isEmpty();
  }

  @Test
  void blank_criteria_are_ignored() {
    assertThat(filter(by(" ", "", null, "", "", " ", "", ""))).hasSameSizeAs(all);
    assertThat(by(" ", "", null, "", "", " ", "", "").isEmpty()).isTrue();
    assertThat(by(null, null, null, null, null, null, null, FPN).isEmpty()).isFalse();
  }

  @Test
  void a_sheet_without_classes_is_never_returned_not_even_by_an_empty_filter() {
    Sheet full = all.getFirst();
    Sheet without =
        new Sheet(
            full.key(),
            full.academicYear(),
            full.semester(),
            full.course(),
            full.courseRoman(),
            full.stream(),
            full.specialty(),
            full.specialtyShort(),
            full.group(),
            full.language(),
            full.subgroups(),
            List.of(),
            List.of(),
            full.electives(),
            full.notes());

    assertThat(SheetBuilder.filter(List.of(without, full), SheetFilter.none()))
        .containsExactly(full);
    SheetFilter bySpecialty = by(null, full.specialty(), null, null, null, null, null, null);
    assertThat(SheetBuilder.filter(List.of(without), bySpecialty, TEACHERS)).isEmpty();
  }

  @Test
  void the_offered_values_come_from_the_sheets() {
    FilterValues values = SheetBuilder.values(all, TEACHERS);

    assertThat(values.specialties()).containsExactly(KST, SIT);
    assertThat(values.courses()).containsExactly(1, 2, 3);
    assertThat(values.groups()).containsExactly("1", "2");
    assertThat(values.studyForms()).containsExactly(Sheet.FULL_TIME, Sheet.PART_TIME);
    assertThat(values.academicYears()).containsExactly("2025/2026", "2026/2027");
    assertThat(values.departments())
        .containsExactly("Компютърни науки и технологии", "Математика", SIT);
    assertThat(values.faculties()).containsExactly(FITA, FPN);
    assertThat(values.teachers())
        .containsEntry("s1", SIT_TEACHER.name())
        .containsEntry("m1", MATH_TEACHER.name())
        .hasSize(3);
  }

  @Test
  void every_offered_value_returns_at_least_one_sheet() {
    FilterValues values = SheetBuilder.values(all, TEACHERS);
    List<SheetFilter> alone = new ArrayList<>();
    values
        .teachers()
        .keySet()
        .forEach(v -> alone.add(by(v, null, null, null, null, null, null, null)));
    values.specialties().forEach(v -> alone.add(by(null, v, null, null, null, null, null, null)));
    values.courses().forEach(v -> alone.add(by(null, null, v, null, null, null, null, null)));
    values.groups().forEach(v -> alone.add(by(null, null, null, v, null, null, null, null)));
    values.studyForms().forEach(v -> alone.add(by(null, null, null, null, v, null, null, null)));
    values.academicYears().forEach(v -> alone.add(by(null, null, null, null, null, v, null, null)));
    values.departments().forEach(v -> alone.add(by(null, null, null, null, null, null, v, null)));
    values.faculties().forEach(v -> alone.add(by(null, null, null, null, null, null, null, v)));

    assertThat(alone).hasSize(3 + 2 + 3 + 2 + 2 + 2 + 3 + 2);
    assertThat(alone).allSatisfy(f -> assertThat(filter(f)).as(f.toString()).isNotEmpty());
  }

  @Test
  void the_offered_values_narrow_to_the_filters_already_chosen() {
    FilterValues partTime =
        SheetBuilder.values(
            filter(by(null, null, null, null, "PART_TIME", null, null, null)), TEACHERS);

    assertThat(partTime.studyForms()).containsExactly(Sheet.PART_TIME);
    assertThat(partTime.courses()).containsExactly(3);
    assertThat(partTime.specialties()).containsExactly(SIT);
    assertThat(partTime.academicYears()).containsExactly("2026/2027");

    FilterValues mathematics =
        SheetBuilder.values(
            filter(by(null, null, 1, null, null, null, "Математика", null)), TEACHERS);
    assertThat(mathematics.teachers()).containsOnlyKeys("m1");
    assertThat(mathematics.departments()).containsExactly("Математика");
    assertThat(mathematics.faculties()).containsExactly(FPN);
    assertThat(mathematics.groups()).containsExactly("1");

    assertThat(SheetBuilder.values(List.of(), TEACHERS).specialties()).isEmpty();
  }
}
