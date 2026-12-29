package bg.tuvarna.timetable.export.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static java.time.DayOfWeek.WEDNESDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.datasets.entity.CourseProjectItem;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.export.entity.CancelledDates;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetCell;
import bg.tuvarna.timetable.export.entity.SheetDay;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.export.entity.SheetFilter;
import bg.tuvarna.timetable.export.entity.SheetRow;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekParity;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Sheets in the official layout (spec "Output format") and their search and filters. */
class SheetsTest {

  private static final StudentGroup MARITIME =
      new StudentGroup("Корабоводене", 2, "BULGARIAN", "1", "а");

  private final Lesson lecture =
      lesson()
          .subject("Компютърни мрежи и Интернет")
          .teacher(T1)
          .groups(A, B)
          .in(HALL)
          .at(MONDAY, 1)
          .build();
  private final Lesson labA =
      lesson()
          .subject("Компютърни мрежи и Интернет")
          .type(LessonType.LAB)
          .teacher(T2)
          .groups(A)
          .weeks(WeekSet.fullTerm().oddWeeks())
          .in(LAB)
          .at(MONDAY, 3)
          .build();
  private final Lesson labB =
      lesson()
          .subject("Компютърни мрежи и Интернет")
          .type(LessonType.LAB)
          .teacher(T2)
          .groups(B)
          .weeks(WeekSet.fullTerm().evenWeeks())
          .in(LAB)
          .at(MONDAY, 3)
          .build();
  private final Lesson otherGroup =
      lesson().subject("Бази от данни").teacher(T2).groups(OTHER).in(LAB).at(WEDNESDAY, 9).build();

  private List<Sheet> sheets(Lesson... lessons) {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, LAB),
            List.of(),
            List.of(T1, T2),
            new ArrayList<>(List.of(lessons)),
            ConstraintWeights.defaults().overrides());
    CourseProjectItem project =
        new CourseProjectItem(
            "ИВАН ПЕТРОВ ИВАНОВ",
            "Web програмиране",
            A.specialty(),
            1,
            "1а",
            "BULGARIAN",
            "408ТВ",
            "1-15");
    return SheetBuilder.build(timetable, List.of(project));
  }

  @Test
  void one_sheet_per_specialty_course_language_and_group() {
    List<Sheet> sheets = sheets(lecture, labA, labB, otherGroup);
    assertThat(sheets).extracting(Sheet::group).containsExactly("1", "2");
    Sheet first = sheets.getFirst();
    assertThat(first.academicYear()).isEqualTo("2026/2027");
    assertThat(first.semester()).isEqualTo("ЗИМЕН");
    assertThat(first.course()).isEqualTo(1);
    assertThat(first.courseRoman()).isEqualTo("I");
    assertThat(first.specialtyShort()).isEqualTo("СИТ");
    assertThat(first.subgroups()).containsExactly("а", "б");
  }

  @Test
  void lectures_span_both_subgroups_and_labs_sit_in_their_row() {
    Sheet sheet = sheets(lecture, labA, labB).getFirst();
    assertThat(sheet.entries())
        .extracting(SheetEntry::subgroup)
        .containsExactly(SheetEntry.ALL_SUBGROUPS, "а", "б");
    SheetDay monday = sheet.days().getFirst();
    assertThat(monday.rows()).extracting(SheetRow::subgroup).containsExactly("а", "б");
    SheetCell lectureCell = monday.rows().get(0).cells().getFirst();
    assertThat(lectureCell.startHour()).isEqualTo(1);
    assertThat(lectureCell.colSpan()).isEqualTo(2);
    assertThat(lectureCell.rowSpan()).isEqualTo(2);
    // Row б starts with the lab at hour 3: hours 1-2 are covered by the lecture.
    assertThat(monday.rows().get(1).cells().getFirst().startHour()).isEqualTo(3);
    // Each row covers all 13 hours exactly once.
    for (SheetRow row : monday.rows()) {
      int covered =
          row.cells().stream().mapToInt(SheetCell::colSpan).sum()
              + (row == monday.rows().get(1) ? lectureCell.colSpan() : 0);
      assertThat(covered).isEqualTo(TimeGrid.HOURS_PER_DAY);
    }
  }

  @Test
  void biweekly_classes_are_labelled_and_even_weeks_are_shaded() {
    Sheet sheet = sheets(lecture, labA, labB).getFirst();
    SheetEntry odd = sheet.entries().get(1);
    SheetEntry even = sheet.entries().get(2);
    assertThat(odd.parity()).isEqualTo(WeekParity.ODD);
    assertThat(odd.weeks()).isEqualTo("неч. седм.");
    assertThat(even.weeks()).isEqualTo("четна седм.");
    SheetCell oddCell = sheet.days().getFirst().rows().get(0).cells().get(1);
    SheetCell evenCell = sheet.days().getFirst().rows().get(1).cells().getFirst();
    assertThat(oddCell.shaded()).isFalse();
    assertThat(evenCell.shaded()).isTrue();
    assertThat(sheet.notes()).contains(SheetBuilder.EVEN_WEEK_NOTE);
  }

  @Test
  void lectures_show_subject_teacher_and_room_with_a_legend_of_abbreviations() {
    Sheet sheet = sheets(lecture).getFirst();
    SheetEntry entry = sheet.entries().getFirst();
    assertThat(entry.subjectShort()).isEqualTo("КМИ");
    assertThat(entry.teacher()).isEqualTo("Д. Преподавател");
    assertThat(entry.room()).isEqualTo("608 Е");
    assertThat(sheet.notes()).contains("КМИ – Компютърни мрежи и Интернет");
  }

  @Test
  void course_projects_have_their_own_cells() {
    Sheet sheet = sheets(lecture).getFirst();
    assertThat(sheet.electives()).containsExactly("к.пр. Web програмиране - 408ТВ (И. Иванов)");
    assertThat(sheet.notes()).contains(SheetBuilder.PROJECTS_NOTE);
    assertThat(sheets(otherGroup).getFirst().electives()).isEmpty();
  }

  @Test
  void overlapping_classes_in_one_row_share_a_cell() {
    Lesson parallel =
        lesson()
            .subject("Друг предмет")
            .type(LessonType.LAB)
            .teacher(T1)
            .groups(A)
            .weeks(WeekSet.fullTerm().evenWeeks())
            .in(HALL)
            .at(MONDAY, 3)
            .build();
    Sheet sheet = sheets(lecture, labA, labB, parallel).getFirst();
    SheetCell shared = sheet.days().getFirst().rows().get(0).cells().get(1);
    assertThat(shared.entries()).hasSize(2);
    assertThat(shared.shaded()).isFalse();
  }

  @Test
  void a_joined_class_shows_each_group_the_weeks_of_its_own_term() {
    Lesson joined =
        lesson().groups(MARITIME, A).shorterTerms(Map.of(MARITIME, 10)).at(MONDAY, 1).build();

    List<Sheet> sheets = sheets(joined);

    SheetEntry maritime = entryOf(sheets, MARITIME);
    assertThat(maritime.weeks()).isEqualTo("седм. 1-10");
    assertThat(maritime.weekNumbers()).containsExactly(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
    SheetEntry other = entryOf(sheets, A);
    assertThat(other.weeks()).isEmpty();
    assertThat(other.weekNumbers()).hasSize(15).endsWith(15);
  }

  @Test
  void a_date_without_the_class_is_only_on_the_sheet_of_a_group_that_has_it_in_that_week() {
    Lesson joined =
        lesson().groups(MARITIME, A).shorterTerms(Map.of(MARITIME, 10)).at(MONDAY, 1).build();
    LocalDate week3 = LocalDate.of(2026, 9, 28);
    LocalDate week12 = LocalDate.of(2026, 11, 30);
    List<Sheet> plain = sheets(joined, labA);

    List<Sheet> marked =
        new CancelledDates(Map.of(joined.getId(), Map.of(12, week12, 3, week3))).mark(plain);

    assertThat(entryOf(marked, MARITIME).cancelledDates()).containsExactly(week3);
    assertThat(entryOf(marked, A).cancelledDates()).containsExactly(week3, week12);
    assertThat(marked.stream().flatMap(sheet -> sheet.entries().stream()))
        .filteredOn(entry -> entry.lessonId().equals(labA.getId()))
        .isNotEmpty()
        .allSatisfy(entry -> assertThat(entry.cancelledDates()).isEmpty());
    // Nothing else of the sheets changes.
    assertThat(marked).extracting(Sheet::days).isEqualTo(plain.stream().map(Sheet::days).toList());
    assertThat(CancelledDates.none().mark(marked)).isEqualTo(marked);
  }

  @Test
  void a_joined_class_after_the_term_of_a_group_is_not_on_its_sheet() {
    Lesson late =
        lesson()
            .groups(MARITIME, A)
            .weeks(WeekSet.range(11, 15))
            .shorterTerms(Map.of(MARITIME, 10))
            .at(MONDAY, 1)
            .build();

    assertThat(sheets(late)).extracting(Sheet::specialty).containsExactly(A.specialty());
  }

  private static SheetEntry entryOf(List<Sheet> sheets, StudentGroup group) {
    return sheets.stream()
        .filter(sheet -> sheet.key().equals(group.cohortKey()))
        .findFirst()
        .orElseThrow()
        .entries()
        .getFirst();
  }

  @Test
  void unplaced_classes_are_left_out() {
    Lesson unplaced = new Lesson(lesson().groups(A).spec(), List.of(HALL));
    Sheet sheet = sheets(lecture, unplaced).getFirst();
    assertThat(sheet.entries()).hasSize(1);
  }

  @Test
  void filter_by_specialty_course_and_group() {
    List<Sheet> all = sheets(lecture, labA, labB, otherGroup);
    assertThat(SheetBuilder.filter(all, SheetFilter.none())).hasSize(2);
    assertThat(SheetBuilder.filter(all, new SheetFilter(null, A.specialty(), 1, "2", null)))
        .extracting(Sheet::group)
        .containsExactly("2");
    assertThat(SheetBuilder.filter(all, new SheetFilter(null, "Друга", null, null, null)))
        .isEmpty();
    assertThat(SheetBuilder.filter(all, new SheetFilter(null, null, 3, null, null))).isEmpty();
    assertThat(SheetBuilder.filter(all, new SheetFilter("", " ", null, "", ""))).hasSize(2);
  }

  @Test
  void filter_by_teacher_keeps_only_their_classes() {
    List<Sheet> all = sheets(lecture, labA, labB, otherGroup);
    List<Sheet> t1 = SheetBuilder.filter(all, new SheetFilter("t1", null, null, null, null));
    assertThat(t1).hasSize(1);
    assertThat(t1.getFirst().entries()).hasSize(1).allMatch(e -> e.teacherId().equals("t1"));
    assertThat(t1.getFirst().days().getFirst().rows().get(1).cells())
        .hasSize(TimeGrid.HOURS_PER_DAY - 2);
  }

  @Test
  void free_text_search_matches_subject_teacher_room_or_specialty() {
    List<Sheet> all = sheets(lecture, labA, labB, otherGroup);
    assertThat(SheetBuilder.filter(all, new SheetFilter(null, null, null, null, "бази")))
        .extracting(Sheet::group)
        .containsExactly("2");
    assertThat(SheetBuilder.filter(all, new SheetFilter(null, null, null, null, "608")))
        .hasSize(1)
        .allMatch(s -> s.entries().size() == 1);
    assertThat(SheetBuilder.filter(all, new SheetFilter(null, null, null, null, "кми"))).hasSize(1);
    assertThat(SheetBuilder.filter(all, new SheetFilter(null, null, null, null, "преподавател")))
        .hasSize(2);
    assertThat(
            SheetBuilder.filter(
                all, new SheetFilter(null, null, null, null, "интернет технологии")))
        .hasSize(2);
    assertThat(SheetBuilder.filter(all, new SheetFilter(null, null, null, null, "няма такова")))
        .isEmpty();
  }

  @Test
  void specialty_code_and_stream_come_from_the_table() {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, LAB),
            List.of(),
            List.of(T1, T2),
            new ArrayList<>(List.of(lecture)),
            ConstraintWeights.defaults().overrides());
    Sheet sheet =
        SheetBuilder.build(
                timetable,
                List.of(),
                List.of(new SpecialtyInfo(A.specialty(), "СИТ*", "VI", "VIII")))
            .getFirst();
    assertThat(sheet.specialtyShort()).isEqualTo("СИТ*");
    assertThat(sheet.stream()).isEqualTo("VI");
    assertThat(sheets(lecture).getFirst().stream()).isEmpty();
  }

  @Test
  void a_group_with_one_subgroup_has_one_row_per_day() {
    Sheet sheet = sheets(otherGroup).getFirst();
    assertThat(sheet.subgroups()).containsExactly("а");
    assertThat(sheet.entries().getFirst().subgroup()).isEqualTo(SheetEntry.ALL_SUBGROUPS);
    assertThat(sheet.days()).allMatch(day -> day.rows().size() == 1);
    assertThat(SheetLayout.layout(List.of(), List.of()).getFirst().rows()).hasSize(1);
  }

  @Test
  void a_subgroup_sees_its_own_classes_and_those_of_the_whole_group_in_one_row() {
    Sheet sheet = sheets(lecture, labA, labB).getFirst();

    Sheet b = SheetBuilder.forSubgroup(sheet, "б");

    assertThat(b.subgroups()).containsExactly("б");
    assertThat(b.entries())
        .extracting(SheetEntry::lessonId)
        .containsExactlyInAnyOrder(lecture.getId(), labB.getId());
    assertThat(b.days().getFirst().rows()).hasSize(1);
    assertThat(b.group()).isEqualTo(sheet.group());
  }
}
