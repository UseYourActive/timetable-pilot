package bg.tuvarna.timetable.render.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.api.model.AcademicHour;
import bg.tuvarna.timetable.api.model.LessonType;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.SheetCell;
import bg.tuvarna.timetable.api.model.SheetDay;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.api.model.SheetRow;
import bg.tuvarna.timetable.api.model.TimeGrid;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Objects;
import org.junit.jupiter.api.Test;

/** The shared renderer keeps the official layout of the server's renderer (ADR 0009). */
class HtmlRendererTest {

  private static final ObjectMapper JSON = new ObjectMapper();

  private static InputStream resource(String name) {
    return Objects.requireNonNull(
        HtmlRendererTest.class.getResourceAsStream("/sample/" + name), name);
  }

  /**
   * sample/*: the sheets, grid and HTML export of the sample (data/ai-sit.json, solved) as the
   * server returned them before the renderer moved into this library.
   */
  @Test
  void the_html_of_the_sample_equals_the_output_before_the_move() throws IOException {
    List<Sheet> sheets;
    TimeGrid grid;
    String before;
    try (InputStream s = resource("sheets.json");
        InputStream g = resource("time-grid.json");
        InputStream h = resource("export-before-move.html")) {
      sheets = JSON.readValue(s, new TypeReference<List<Sheet>>() {});
      grid = JSON.readValue(g, TimeGrid.class);
      before = new String(h.readAllBytes(), StandardCharsets.UTF_8);
    }

    assertThat(sheets).hasSizeGreaterThan(1);
    assertThat(HtmlRenderer.render(sheets, grid)).isEqualTo(before);
  }

  @Test
  void no_sheets_says_so() {
    assertThat(HtmlRenderer.render(List.of(), grid()))
        .startsWith("<!DOCTYPE html>")
        .contains("<p>Няма разписи, отговарящи на търсенето.</p>")
        .endsWith("</body>\n</html>\n");
  }

  @Test
  void lecture_and_exercise_follow_the_layout_and_are_escaped() {
    SheetEntry lecture =
        entry(LessonType.LECTURE, "л.", HtmlRenderer.ALL_SUBGROUPS, "").subject("Среди <C#>");
    SheetEntry lab = entry(LessonType.LAB, "л.у.", "б", "2-14 четни");
    Sheet sheet =
        new Sheet()
            .academicYear("2026/2027").semester("ЗИМЕН").course(1).courseRoman(null).stream("")
                .specialty("Софтуерни и интернет технологии")
                .specialtyShort("СИТ")
                .group("1")
                .language("ENGLISH")
                .entries(List.of(lecture, lab))
                .days(
                    List.of(
                        new SheetDay()
                            .label("вторник")
                            .rows(
                                List.of(
                                    new SheetRow()
                                        .cells(
                                            List.of(
                                                cell(List.of(0), 2, 2, false),
                                                cell(List.of(), 1, 1, false))),
                                    new SheetRow().cells(List.of(cell(List.of(1), 1, 1, true)))))))
                .electives(List.of("ООП"))
                .notes(List.of("Бележка & още"));

    String html = HtmlRenderer.render(List.of(sheet), grid());

    assertThat(html)
        .contains("<col style=\"width:70px\"><col><col></colgroup>")
        .contains("<th class=\"hour\">7<sup>15</sup> - 8<sup>00</sup></th>")
        .contains("<td class=\"big\">—</td>")
        .contains("СИТ (ENGLISH)")
        .contains("<td class=\"day\" rowspan=\"2\">вторник</td>")
        .contains("<td class=\"cell\" colspan=\"2\" rowspan=\"2\">")
        .contains("<td class=\"cell\"></td>")
        .contains("<td class=\"cell shaded\">")
        .contains("title=\"Среди &lt;C#&gt;\">л. СИ<span class=\"teacher\">")
        .contains("<span class=\"weeks\">(2-14 четни)</span> б) л.у. СИ - 302")
        .contains("<b>Курсови проекти:</b> ООП")
        .contains("<li>Бележка &amp; още</li>");
  }

  @Test
  void a_part_time_sheet_has_the_part_time_hours_and_no_stream() {
    Sheet sheet =
        new Sheet()
            .academicYear("2026/2027").semester("ЗИМЕН").course(1).courseRoman("I").stream("")
                .specialty("Индустриален мениджмънт (задочно)")
                .specialtyShort("ИМ")
                .group("1")
                .language("BULGARIAN")
                .entries(List.of())
                .days(
                    List.of(
                        new SheetDay()
                            .day("MONDAY")
                            .label("31.08.2026 г.")
                            .date(java.time.LocalDate.of(2026, 8, 31))
                            .rows(
                                List.of(
                                    new SheetRow().cells(List.of(cell(List.of(), 1, 1, false)))))))
                .electives(List.of())
                .notes(List.of());
    TimeGrid grid =
        grid()
            .partTimeHours(
                List.of(
                    new AcademicHour().index(1).start("07:15").end("08:00").period(1),
                    new AcademicHour().index(2).start("13:15").end("14:00").period(4)));

    String html = HtmlRenderer.render(List.of(sheet), grid);

    assertThat(html)
        .contains("<th class=\"hour\">13<sup>15</sup> - 14<sup>00</sup></th>")
        .doesNotContain("08<sup>10</sup>", "8<sup>10</sup>", "поток", ">—<")
        .contains(
            "<td colspan=\"2\" class=\"big\" title=\"Индустриален мениджмънт (задочно)\">ИМ</td>")
        .contains("<td colspan=\"2\" class=\"label\">спец.</td>");
    assertThat(HtmlRenderer.render(List.of(sheet.days(List.of())), grid))
        .contains("8<sup>10</sup>", "поток");
  }

  private static TimeGrid grid() {
    return new TimeGrid()
        .hours(
            List.of(
                new AcademicHour().index(1).start("07:15").end("08:00").period(1),
                new AcademicHour().index(2).start("08:10").end("08:55").period(1)));
  }

  private static SheetEntry entry(LessonType type, String label, String subgroup, String weeks) {
    return new SheetEntry()
        .type(type)
        .typeLabel(label)
        .subject("Среди")
        .subjectShort("СИ")
        .teacher("Р. Радков")
        .room("302")
        .subgroup(subgroup)
        .weeks(weeks);
  }

  private static SheetCell cell(List<Integer> entries, int cols, int rows, boolean shaded) {
    return new SheetCell().entries(entries).colSpan(cols).rowSpan(rows).shaded(shaded);
  }
}
