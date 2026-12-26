package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.TUESDAY;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.datasets.entity.CourseProjectItem;
import bg.tuvarna.timetable.export.control.SheetBuilder;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekParity;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import bg.tuvarna.timetable.render.control.HtmlRenderer;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * The server's HTML export follows the official layout (docs/reference/example-timetable.png): its
 * sheets, mapped to the contract, rendered by the shared renderer (ADR 0009).
 */
class HtmlExportTest {

  private static String render(List<Sheet> sheets) {
    return HtmlRenderer.render(
        sheets.stream().map(TimetablesResource::sheet).toList(), new GridResource().getTimeGrid());
  }

  private Sheet sheet() {
    var lecture =
        lesson()
            .subject("Програмни среди <C#>")
            .teacher(T1)
            .groups(A, B)
            .in(HALL)
            .at(TUESDAY, 7)
            .build();
    var lab =
        lesson()
            .subject("Програмни среди <C#>")
            .type(LessonType.LAB)
            .groups(B)
            .weeks(WeekSet.fullTerm().evenWeeks())
            .in(LAB)
            .at(TUESDAY, 11)
            .build();
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, LAB),
            List.of(),
            List.of(T1),
            new ArrayList<>(List.of(lecture, lab)),
            ConstraintWeights.defaults().overrides());
    CourseProjectItem project =
        new CourseProjectItem("И И", "ООП", A.specialty(), 1, "1б", "BULGARIAN", "", "");
    return SheetBuilder.build(timetable, List.of(project)).getFirst();
  }

  @Test
  void header_has_year_semester_title_course_stream_specialty_and_group() {
    String html = render(List.of(sheet()));
    assertThat(html)
        .startsWith("<!DOCTYPE html>")
        .contains("2026/2027", "ЗИМЕН", "РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ", ">I<", ">СИТ<", ">1<")
        .contains("учебна година", "семестър", "курс", "поток", "спец.", "група")
        .contains("7<sup>15</sup> - 8<sup>00</sup>", "19<sup>15</sup> - 20<sup>00</sup>");
  }

  @Test
  void days_down_the_side_with_two_rows_and_spanning_lectures() {
    String html = render(List.of(sheet()));
    assertThat(html).contains("rowspan=\"2\">понеделник", "rowspan=\"2\">петък");
    assertThat(html).contains("<td class=\"cell\" colspan=\"2\" rowspan=\"2\">");
    assertThat(html).contains("л. ПС", "Д. Преподавател", "608 Е");
  }

  @Test
  void exercises_show_subgroup_subject_and_room_and_even_weeks_are_grey() {
    String html = render(List.of(sheet()));
    assertThat(html).contains("class=\"cell shaded\"", "(четна седм.)", "б) л.у. ПС - 408 ТВ");
    assertThat(html).contains("Курсови проекти:", "к.пр. ООП", "Забележка:");
  }

  @Test
  void text_is_escaped() {
    String html = render(List.of(sheet()));
    assertThat(html).contains("Програмни среди &lt;C#&gt;").doesNotContain("<C#>");
    assertThat(HtmlRenderer.esc("a & \"b\"")).isEqualTo("a &amp; &quot;b&quot;");
  }

  @Test
  void english_groups_and_empty_results() {
    Sheet sheet = sheet();
    Sheet english =
        new Sheet(
            sheet.key(),
            sheet.academicYear(),
            sheet.semester(),
            sheet.course(),
            sheet.courseRoman(),
            "VI",
            sheet.specialty(),
            sheet.specialtyShort(),
            sheet.group(),
            "ENGLISH",
            sheet.subgroups(),
            sheet.entries(),
            sheet.days(),
            List.of(),
            List.of());
    assertThat(render(List.of(english)))
        .contains("СИТ (ENGLISH)", ">VI<")
        .doesNotContain("Забележка");
    assertThat(render(List.of())).contains("Няма разписи");
  }

  @Test
  void whole_group_exercise_has_no_subgroup_prefix() {
    SheetEntry seminar =
        new SheetEntry(
            "x",
            TUESDAY,
            1,
            2,
            SheetEntry.ALL_SUBGROUPS,
            LessonType.SEMINAR,
            "Тест",
            "Тест",
            "Д. Преподавател",
            "t1",
            "105 ТВ",
            "седм. 1-7",
            WeekParity.EVERY);
    assertThat(HtmlRenderer.entry(TimetablesResource.entry(seminar)))
        .contains("(седм. 1-7)</span> с.у. Тест - 105 ТВ");
    StudentGroup unused = A;
    assertThat(unused).isNotNull();
  }
}
