package bg.tuvarna.timetable.export.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetCell;
import bg.tuvarna.timetable.export.entity.SheetDay;
import bg.tuvarna.timetable.export.entity.SheetFilter;
import bg.tuvarna.timetable.export.entity.SheetRow;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/**
 * Part-time sheets (R9) in the structure of docs/reference/example-part-time-im-course-1-week-1.png
 * and the two after it: one sheet per week, Monday to Saturday with the date as the day label,
 * 3-hour blocks at 8:15 and 14:15, the break at 13:15 free, the holiday 07.09.2026 grey.
 */
class PartTimeSheetsTest {

  private static final LocalDate MONDAY_31_08 = LocalDate.of(2026, 8, 31);
  private static final LocalDate HOLIDAY = LocalDate.of(2026, 9, 7);
  private static final PartTimePeriod PERIOD =
      new PartTimePeriod(MONDAY_31_08, LocalDate.of(2026, 9, 19), Set.of(HOLIDAY));

  /** "л. Математика" on 31.08.2026 at 14:15–17:00, as on the official week 1 sheet. */
  private final Lesson lecture =
      lesson()
          .subject("Математика")
          .teacher(T1)
          .groups(A, B)
          .hours(3)
          .in(HALL)
          .on(MONDAY_31_08, 8)
          .build();

  /** A seminar of subgroup а on 01.09.2026 at 8:15–11:00. */
  private final Lesson seminar =
      lesson()
          .subject("Мениджмънт")
          .type(LessonType.SEMINAR)
          .teacher(T2)
          .groups(A)
          .hours(3)
          .in(LAB)
          .on(MONDAY_31_08.plusDays(1), 2)
          .build();

  /** A lecture of the second week, on 08.09.2026 at 8:15–11:00. */
  private final Lesson secondWeek =
      lesson()
          .subject("Физика")
          .teacher(T1)
          .groups(A, B)
          .hours(3)
          .in(HALL)
          .on(LocalDate.of(2026, 9, 8), 2)
          .build();

  /** A lecture of the third week, on 15.09.2026 at 8:15–11:00. */
  private final Lesson thirdWeek =
      lesson()
          .subject("Химия")
          .teacher(T1)
          .groups(A, B)
          .hours(3)
          .in(HALL)
          .on(LocalDate.of(2026, 9, 15), 2)
          .build();

  private List<Sheet> sheets(Lesson... lessons) {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, LAB),
            List.of(),
            List.of(T1, T2),
            new ArrayList<>(List.of(lessons)),
            ConstraintWeights.defaults().overrides());
    timetable.setPartTimePeriods(List.of(PERIOD));
    return SheetBuilder.build(timetable, List.of());
  }

  @Test
  void one_sheet_per_week_of_the_period_with_a_row_per_date_from_monday_to_saturday() {
    List<Sheet> sheets = sheets(lecture, seminar, secondWeek, thirdWeek);

    assertThat(sheets).hasSize(3);
    assertThat(sheets).extracting(Sheet::key).allMatch(key -> key.matches(".*/[123]"));
    assertThat(sheets.getFirst().days())
        .extracting(SheetDay::label)
        .containsExactly(
            "31.08.2026 г.",
            "01.09.2026 г.",
            "02.09.2026 г.",
            "03.09.2026 г.",
            "04.09.2026 г.",
            "05.09.2026 г.");
    assertThat(sheets.getLast().days())
        .extracting(SheetDay::date)
        .first()
        .isEqualTo(LocalDate.of(2026, 9, 14));
    assertThat(sheets.getLast().days()).hasSize(6);
    assertThat(sheets)
        .allSatisfy(sheet ->
            assertThat(sheet.days())
                .allSatisfy(day -> {
                  assertThat(day.rows()).extracting(SheetRow::subgroup).containsExactly("а", "б");
                }));
  }

  @Test
  void each_week_holds_only_its_own_classes() {
    List<Sheet> sheets = sheets(lecture, seminar, secondWeek, thirdWeek);

    assertThat(sheets.get(0).entries()).hasSize(2);
    assertThat(sheets.get(1).entries())
        .singleElement()
        .satisfies(entry -> {
          assertThat(entry.subject()).isEqualTo("Физика");
          assertThat(entry.date()).isEqualTo(LocalDate.of(2026, 9, 8));
        });
    assertThat(sheets.get(2).entries())
        .singleElement()
        .satisfies(entry -> assertThat(entry.subject()).isEqualTo("Химия"));
  }

  @Test
  void a_week_without_classes_in_the_middle_gives_no_sheet_and_the_others_keep_key_and_dates() {
    List<Sheet> sheets = sheets(lecture, thirdWeek);

    assertThat(sheets)
        .extracting(Sheet::key)
        .containsExactly(A.cohortKey() + "/1", A.cohortKey() + "/3");
    assertThat(dates(sheets.get(0))).isEqualTo(PERIOD.weeks().get(0));
    assertThat(dates(sheets.get(1))).isEqualTo(PERIOD.weeks().get(2));
  }

  @Test
  void a_first_week_without_classes_gives_no_sheet_and_the_second_keeps_its_holiday() {
    assertThat(sheets(secondWeek))
        .singleElement()
        .satisfies(sheet -> {
          assertThat(sheet.key()).isEqualTo(A.cohortKey() + "/2");
          assertThat(dates(sheet)).isEqualTo(PERIOD.weeks().get(1));
          assertThat(sheet.days())
              .filteredOn(SheetDay::holiday)
              .extracting(SheetDay::date)
              .containsExactly(HOLIDAY);
        });
  }

  @Test
  void a_part_time_cohort_without_classes_in_any_week_gives_no_sheet() {
    LessonSpec spec = lesson().teacher(T1).groups(A, B).hours(3).spec();
    Lesson unplaced = new Lesson(spec, List.of(HALL), PERIOD.timeslots(3));

    assertThat(sheets(unplaced)).isEmpty();
  }

  @Test
  void a_weekly_cohort_without_a_placed_class_gives_no_sheet() {
    LessonSpec spec = lesson().teacher(T1).groups(A, B).spec();

    assertThat(sheets(new Lesson(spec, List.of(HALL)))).isEmpty();
  }

  private static List<LocalDate> dates(Sheet sheet) {
    return sheet.days().stream().map(SheetDay::date).toList();
  }

  @Test
  void a_3_hour_block_spans_three_columns_and_the_break_stays_free() {
    Sheet week = sheets(lecture, seminar).getFirst();

    SheetDay monday = week.days().getFirst();
    assertThat(monday.day()).isEqualTo(MONDAY);
    SheetCell afternoon = cellAt(monday.rows().getFirst(), 8);
    assertThat(afternoon.colSpan()).isEqualTo(3);
    assertThat(afternoon.rowSpan()).isEqualTo(2);
    assertThat(afternoon.entries()).hasSize(1);
    assertThat(cellAt(monday.rows().getFirst(), 7).entries()).isEmpty();

    SheetDay tuesday = week.days().get(1);
    SheetCell morning = cellAt(tuesday.rows().getFirst(), 2);
    assertThat(morning.colSpan()).isEqualTo(3);
    assertThat(morning.rowSpan()).isEqualTo(1);
    assertThat(cellAt(tuesday.rows().get(1), 2).entries()).isEmpty();
  }

  @Test
  void the_holiday_is_free_and_grey() {
    SheetDay holiday = sheets(lecture, secondWeek).get(1).days().getFirst();

    assertThat(holiday.date()).isEqualTo(HOLIDAY);
    assertThat(holiday.holiday()).isTrue();
    assertThat(holiday.label()).isEqualTo("07.09.2026 г.");
    assertThat(holiday.rows())
        .allSatisfy(row ->
            assertThat(row.cells())
                .hasSize(TimeGrid.HOURS_PER_DAY)
                .allSatisfy(cell -> {
                  assertThat(cell.shaded()).isTrue();
                  assertThat(cell.entries()).isEmpty();
                }));
  }

  @Test
  void a_teacher_filter_keeps_the_dated_layout() {
    List<Sheet> filtered =
        SheetBuilder.filter(
            sheets(lecture, seminar, secondWeek), new SheetFilter(T2.id(), null, null, null, null));

    assertThat(filtered)
        .singleElement()
        .satisfies(sheet -> {
          assertThat(sheet.entries()).hasSize(1);
          assertThat(sheet.days()).extracting(SheetDay::date).doesNotContainNull().hasSize(6);
          assertThat(cellAt(sheet.days().get(1).rows().getFirst(), 2).entries()).hasSize(1);
        });
  }

  @Test
  void weekly_sheets_are_unchanged() {
    Lesson weekly = lesson().teacher(T1).groups(A, B).in(HALL).at(MONDAY, 1).build();

    assertThat(sheets(weekly))
        .singleElement()
        .satisfies(sheet -> {
          assertThat(sheet.days()).extracting(SheetDay::label).first().isEqualTo("понеделник");
          assertThat(sheet.days()).extracting(SheetDay::date).containsOnlyNulls();
        });
  }

  private static SheetCell cellAt(SheetRow row, int hour) {
    return row.cells().stream()
        .filter(cell -> cell.startHour() <= hour && hour < cell.startHour() + cell.colSpan())
        .findFirst()
        .orElseThrow();
  }
}
