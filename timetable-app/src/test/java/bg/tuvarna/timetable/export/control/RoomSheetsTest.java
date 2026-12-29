package bg.tuvarna.timetable.export.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.GYM;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.FRIDAY;
import static java.time.DayOfWeek.MONDAY;
import static java.time.DayOfWeek.TUESDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.export.entity.CancelledDates;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetCell;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.export.entity.SheetRoom;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.control.LessonMother;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** One weekly sheet per room with its classes and occupancy (ticket #185). */
class RoomSheetsTest {

  private static List<Sheet> sheets(List<Room> rooms, List<SpecialtyInfo> info, Lesson... lessons) {
    return RoomSheets.build(
        new Timetable(
            TimeGrid.timeslots(),
            rooms,
            List.of(),
            List.of(T1, T2),
            new ArrayList<>(List.of(lessons)),
            ConstraintWeights.defaults().overrides()),
        info);
  }

  private static Sheet sheet(Room room, Lesson... lessons) {
    return sheets(List.of(room), List.of(), lessons).getFirst();
  }

  private static SheetRoom header(Sheet sheet) {
    SheetRoom room = sheet.room();
    assertThat(room).isNotNull();
    return room;
  }

  private static LessonMother lab() {
    return lesson().type(LessonType.LAB).in(LAB);
  }

  @Test
  void every_room_has_a_sheet_sorted_by_id_also_an_empty_one() {
    List<Sheet> sheets = sheets(List.of(HALL, LAB), List.of(), lesson().in(HALL).build());

    assertThat(sheets)
        .extracting(Sheet::room)
        .containsExactly(
            new SheetRoom("408 ТВ", RoomType.COMPUTER_LAB, 30, 0.0),
            new SheetRoom("608 Е", RoomType.LECTURE_HALL, 150, 3.1));
    Sheet empty = sheets.getFirst();
    assertThat(empty.key()).isEqualTo("room|408 ТВ");
    assertThat(empty.entries()).isEmpty();
    assertThat(empty.notes()).isEmpty();
    assertThat(empty.academicYear()).isEqualTo("2026/2027");
    assertThat(empty.semester()).isEqualTo("ЗИМЕН");
    assertThat(empty.subgroups()).isEmpty();
    assertThat(empty.specialty()).isEmpty();
    assertThat(empty.group()).isEmpty();
    assertThat(empty.days())
        .hasSize(5)
        .allSatisfy(day ->
            assertThat(day.rows())
                .singleElement()
                .satisfies(row -> assertThat(row.cells()).hasSize(TimeGrid.HOURS_PER_DAY)));
  }

  @Test
  void a_timetable_without_classes_still_has_its_rooms() {
    Sheet sheet = sheet(HALL);
    assertThat(sheet.academicYear()).isEmpty();
    assertThat(sheet.semester()).isEmpty();
    assertThat(header(sheet).occupancy()).isZero();
  }

  @Test
  void a_stream_lecture_appears_once_with_all_its_groups() {
    StudentGroup english = new StudentGroup("Компютърни системи", 2, "ENGLISH", "4", "а");
    Lesson lecture =
        lesson()
            .subject("Бази от данни")
            .teacher(T1)
            .groups(A, B, OTHER, english)
            .in(HALL)
            .at(TUESDAY, 5)
            .build();
    Sheet sheet =
        sheets(
                List.of(HALL),
                List.of(new SpecialtyInfo("Компютърни системи", "КСТ", "I", "II")),
                lecture)
            .getFirst();

    assertThat(sheet.entries())
        .singleElement()
        .satisfies(entry -> {
          assertThat(entry.lessonId()).isEqualTo(lecture.getId());
          assertThat(entry.groups())
              .isEqualTo("КСТ 2 к. гр. 4 а (ENGLISH); СИТ 1 к. гр. 1 а,б; СИТ 1 к. гр. 2 а");
          assertThat(entry.subject()).isEqualTo("Бази от данни");
          assertThat(entry.teacher()).isEqualTo("Д. Преподавател");
          assertThat(entry.day()).isEqualTo(TUESDAY);
          assertThat(entry.startHour()).isEqualTo(5);
          assertThat(entry.hours()).isEqualTo(2);
        });
    assertThat(sheet.notes()).containsExactly("БД – Бази от данни");
  }

  @Test
  void specialties_with_the_same_code_are_written_in_full() {
    StudentGroup one = new StudentGroup("Електроенергетика", 1, "BULGARIAN", "1", "а");
    StudentGroup two = new StudentGroup("Електрообзавеждане", 1, "BULGARIAN", "1", "а");
    Sheet sheet =
        sheets(
                List.of(HALL),
                List.of(
                    new SpecialtyInfo(one.specialty(), "ЕЕЗ", "", ""),
                    new SpecialtyInfo(two.specialty(), "ЕЕЗ", "", "")),
                lesson().groups(one, two).in(HALL).build())
            .getFirst();
    assertThat(sheet.entries())
        .extracting(SheetEntry::groups)
        .containsExactly("Електроенергетика 1 к. гр. 1 а; Електрообзавеждане 1 к. гр. 1 а");
  }

  @Test
  void a_group_whose_term_ends_before_the_class_starts_does_not_attend() {
    Sheet sheet =
        sheet(
            HALL,
            lesson()
                .groups(A, OTHER)
                .weeks(WeekSet.range(11, 15))
                .shorterTerms(Map.of(OTHER, 10))
                .in(HALL)
                .build());
    assertThat(sheet.entries()).extracting(SheetEntry::groups).containsExactly("СИТ 1 к. гр. 1 а");
  }

  @Test
  void a_room_sheet_has_every_date_without_the_class_and_keeps_its_room_and_groups() {
    Lesson joined =
        lesson().groups(A, OTHER).shorterTerms(Map.of(OTHER, 10)).in(HALL).at(MONDAY, 1).build();
    LocalDate week12 = LocalDate.of(2026, 11, 30);
    Sheet plain = sheet(HALL, joined);

    Sheet marked =
        new CancelledDates(Map.of(joined.getId(), Map.of(12, week12)))
            .mark(List.of(plain))
            .getFirst();

    assertThat(marked.room()).isEqualTo(plain.room());
    assertThat(marked.entries())
        .singleElement()
        .satisfies(entry -> {
          assertThat(entry.cancelledDates()).containsExactly(week12);
          assertThat(entry.groups()).isEqualTo(plain.entries().getFirst().groups()).isNotNull();
        });
  }

  @Test
  void odd_and_even_weeks_share_one_cell_with_the_note() {
    Lesson odd = lab().groups(A).weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 3).build();
    Lesson even = lab().groups(B).weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 3).build();
    Sheet sheet = sheet(LAB, odd, even);

    List<SheetCell> filled =
        sheet.days().getFirst().rows().getFirst().cells().stream()
            .filter(cell -> !cell.entries().isEmpty())
            .toList();
    assertThat(filled)
        .singleElement()
        .satisfies(cell -> {
          assertThat(cell.startHour()).isEqualTo(3);
          assertThat(cell.colSpan()).isEqualTo(2);
          assertThat(cell.entries()).containsExactly(0, 1);
          assertThat(cell.shaded()).isFalse();
        });
    assertThat(sheet.notes()).contains(SheetBuilder.EVEN_WEEK_NOTE);
    assertThat(header(sheet).occupancy()).isEqualTo(3.1);
    assertThat(sheet(LAB, odd).notes()).doesNotContain(SheetBuilder.EVEN_WEEK_NOTE);
  }

  @Test
  void classes_are_sorted_by_day_and_hour() {
    Lesson late = lesson().in(HALL).at(FRIDAY, 1).build();
    Lesson noon = lesson().in(HALL).at(MONDAY, 5).build();
    Lesson early = lesson().in(HALL).at(MONDAY, 1).build();
    assertThat(sheet(HALL, late, noon, early).entries())
        .extracting(SheetEntry::lessonId)
        .containsExactly(early.getId(), noon.getId(), late.getId());
  }

  @Test
  void a_class_of_every_week_takes_twice_the_share_of_a_biweekly_one() {
    assertThat(header(sheet(HALL, lesson().in(HALL).build())).occupancy()).isEqualTo(3.1);
    for (WeekSet weeks : List.of(WeekSet.fullTerm().oddWeeks(), WeekSet.fullTerm().evenWeeks())) {
      assertThat(header(sheet(LAB, lab().weeks(weeks).build())).occupancy()).isEqualTo(1.5);
    }
  }

  @Test
  void overlapping_classes_in_a_sports_hall_count_once() {
    LessonMother sport = lesson().type(LessonType.SPORT).in(GYM);
    Sheet sheet = sheet(GYM, sport.groups(A).build(), sport.groups(B).build());
    assertThat(sheet.entries()).hasSize(2);
    assertThat(header(sheet).occupancy()).isEqualTo(3.1);
  }

  @Test
  void a_full_shared_hall_is_100_percent() {
    List<Lesson> lessons = new ArrayList<>();
    for (DayOfWeek day : TimeGrid.DAYS) {
      for (int i = 0; i < 2; i++) {
        lessons.add(lesson().hours(TimeGrid.HOURS_PER_DAY).in(GYM).at(day, 1).build());
      }
    }
    assertThat(header(sheet(GYM, lessons.toArray(Lesson[]::new))).occupancy()).isEqualTo(100.0);
  }

  @Test
  void dated_and_unplaced_classes_are_left_out() {
    Lesson dated = lesson().in(HALL).on(LocalDate.of(2026, 9, 5), 2).build();
    Lesson unplaced = lesson().in(HALL).build();
    unplaced.setTimeslot(null);
    Sheet sheet = sheet(HALL, dated, unplaced);
    assertThat(sheet.entries()).isEmpty();
    assertThat(header(sheet).occupancy()).isZero();
  }

  @Test
  void room_and_type_filter_together() {
    List<Sheet> sheets = sheets(List.of(HALL, LAB, GYM), List.of());
    assertThat(RoomSheets.filter(sheets, null, null)).isEqualTo(sheets);
    assertThat(RoomSheets.filter(sheets, " ", null)).isEqualTo(sheets);
    assertThat(RoomSheets.filter(sheets, "608 Е", null))
        .extracting(sheet -> header(sheet).id())
        .containsExactly("608 Е");
    assertThat(RoomSheets.filter(sheets, null, RoomType.COMPUTER_LAB))
        .extracting(sheet -> header(sheet).id())
        .containsExactly("408 ТВ");
    assertThat(RoomSheets.filter(sheets, "608 Е", RoomType.LECTURE_HALL)).hasSize(1);
    assertThat(RoomSheets.filter(sheets, "608 Е", RoomType.COMPUTER_LAB)).isEmpty();
    assertThat(RoomSheets.filter(sheets, "няма", null)).isEmpty();
  }

  @Test
  void the_sheet_of_a_group_is_not_a_room_sheet() {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL),
            List.of(),
            List.of(T1),
            new ArrayList<>(List.of(lesson().build())),
            ConstraintWeights.defaults().overrides());
    List<Sheet> groups = SheetBuilder.build(timetable, List.of());
    assertThat(groups).isNotEmpty().allSatisfy(sheet -> assertThat(sheet.room()).isNull());
    assertThat(groups.getFirst().entries())
        .allSatisfy(entry -> assertThat(entry.groups()).isNull());
    assertThat(RoomSheets.filter(groups, null, null)).isEmpty();
  }
}
