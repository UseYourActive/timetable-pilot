package bg.tuvarna.timetable.render.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.render.entity.ExamDocument;
import bg.tuvarna.timetable.render.entity.ExamDocument.Heading;
import bg.tuvarna.timetable.render.entity.ExamDocument.Owner;
import bg.tuvarna.timetable.render.entity.ExamDocument.Place;
import bg.tuvarna.timetable.render.entity.ExamDocument.Row;
import bg.tuvarna.timetable.render.entity.ExamDocument.Table;
import bg.tuvarna.timetable.render.entity.ExamDocument.UnplacedExam;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/** The exam schedule in the layout of the official exam pages (F12). */
class ExamHtmlRendererTest {

  private static final LocalDate FIRST = LocalDate.of(2027, 1, 11);
  private static final LocalDate LAST = LocalDate.of(2027, 1, 30);
  private static final Place REGULAR =
      new Place(LocalDate.of(2027, 1, 28), LocalTime.of(9, 0), "608 Е");
  private static final Place RESIT =
      new Place(LocalDate.of(2027, 2, 5), LocalTime.of(13, 30), "101 Е");
  private static final String REGULAR_CELLS = "<td>28.01.2027</td><td>608 Е</td><td>9</td>";
  private static final String RESIT_CELLS = "<td>05.02.2027</td><td>101 Е</td><td>13:30</td>";
  private static final String NO_CELLS = "<td></td><td></td><td></td>";

  private static Heading heading(@Nullable String year) {
    return new Heading("ИЗПИТНА СЕСИЯ", "редовно обучение", year, FIRST, LAST);
  }

  private static String render(List<Table> tables, UnplacedExam... unplaced) {
    return ExamHtmlRenderer.render(
        new ExamDocument(heading("уч. 2026/2027 г., зимен семестър"), tables, List.of(unplaced)));
  }

  private static String text(String value) {
    return "<td class=\"text\">" + value + "</td>";
  }

  @Test
  void a_standalone_bulgarian_document_with_the_lines_of_the_session() {
    String html = render(List.of());
    assertThat(html)
        .startsWith("<!DOCTYPE html>\n<html lang=\"bg\">")
        .contains("<meta charset=\"UTF-8\">")
        .contains("<title>ИЗПИТНА СЕСИЯ – редовно обучение</title>")
        .contains("<h1>ИЗПИТНА СЕСИЯ</h1>", "<p>редовно обучение</p>")
        .contains("<p>уч. 2026/2027 г., зимен семестър</p>")
        .contains("<p>11.01.2027 – 30.01.2027 г.</p>")
        .endsWith("</body>\n</html>\n")
        .doesNotContain("http", "src=", "href=", "<link", "<script", "@import", "url(");
  }

  @Test
  void a_session_without_a_year_has_no_line_for_it() {
    String html = ExamHtmlRenderer.render(new ExamDocument(heading(null), List.of(), List.of()));
    assertThat(html)
        .doesNotContain("null", "уч.", "<p></p>")
        .contains("11.01.2027 – 30.01.2027 г.");
  }

  @Test
  void a_group_table_has_course_group_and_specialty_above_five_columns() {
    String html =
        render(
            List.of(
                new Table(
                    new Owner(2, "1.2", "СИТ"),
                    false,
                    List.of(new Row("Бази данни", "Р. Радков", REGULAR, null)))));
    assertThat(html)
        .contains(
            """
            <table class="group">
            <thead>
            <tr><th>Курс</th><th>Група</th><th colspan="3">Специалност</th></tr>
            <tr class="owner"><td>2</td><td>1.2</td><td colspan="3">СИТ</td></tr>
            <tr><th>Дисциплина</th><th>Преподавател</th><th>Дата</th><th>Зала</th><th>Час</th></tr>
            </thead>
            <tbody>
            """
                + "<tr>"
                + text("Бази данни")
                + text("Р. Радков")
                + REGULAR_CELLS
                + "</tr>\n</tbody>")
        .doesNotContain("Поправителна сесия", "Неразпределени", "Няма изпити");
  }

  @Test
  void a_part_time_table_shows_the_regular_exam_and_the_resit_side_by_side() {
    String html =
        render(
            List.of(
                new Table(
                    new Owner(3, null, "КСТ"),
                    true,
                    List.of(
                        new Row("А", "Т", REGULAR, RESIT),
                        new Row("Б", "Т", REGULAR, null),
                        new Row("В", "Т", null, RESIT)))));
    assertThat(html)
        .contains(
            "<tr><th>Курс</th><th colspan=\"7\">Специалност</th></tr>",
            "<td>3</td><td colspan=\"7\">КСТ</td>",
            "<th colspan=\"3\">Редовна сесия</th><th colspan=\"3\">Поправителна сесия</th>",
            text("А") + text("Т") + REGULAR_CELLS + RESIT_CELLS + "</tr>",
            text("Б") + text("Т") + REGULAR_CELLS + NO_CELLS + "</tr>",
            text("В") + text("Т") + NO_CELLS + RESIT_CELLS + "</tr>")
        .doesNotContain("Група");
  }

  @Test
  void exams_without_groups_are_numbered_rows_of_one_table() {
    String html =
        render(
            List.of(
                new Table(
                    null,
                    false,
                    List.of(new Row("А", "Т1", REGULAR, null), new Row("Б", "Т2", RESIT, null)))));
    assertThat(html)
        .contains(
            "<table class=\"all\">",
            "<tr><th>№</th><th>Преподавател</th><th>Дата</th><th>Зала</th><th>Час</th></tr>",
            "<tr><td>1</td>" + text("Т1") + REGULAR_CELLS + "</tr>",
            "<tr><td>2</td>" + text("Т2") + RESIT_CELLS + "</tr>")
        .doesNotContain("Дисциплина", "Курс");
  }

  @Test
  void unplaced_exams_stand_at_the_end_and_a_resit_is_marked() {
    String html =
        render(
            List.of(),
            new UnplacedExam("А", "Т1", "СИТ 2к. 1, СИТ 2к. 2", false),
            new UnplacedExam("Б", "Т2", "", true));
    assertThat(html)
        .contains(
            "<h2>Неразпределени изпити</h2>",
            "<tr>" + text("А") + text("Т1") + text("СИТ 2к. 1, СИТ 2к. 2") + "</tr>",
            "<tr>" + text("Б (поправителен)") + text("Т2") + text("") + "</tr>")
        .doesNotContain("Няма изпити");
  }

  @Test
  void nothing_found_says_so() {
    assertThat(render(List.of()))
        .contains("<p>Няма изпити, отговарящи на търсенето.</p>")
        .doesNotContain("<table", "Неразпределени");
  }

  @Test
  void every_text_is_escaped() {
    String raw = "Програмни среди <C#> & \"X\"";
    String escaped = "Програмни среди &lt;C#&gt; &amp; &quot;X&quot;";
    Place place = new Place(FIRST, LocalTime.of(9, 0), raw);
    String html =
        ExamHtmlRenderer.render(
            new ExamDocument(
                new Heading(raw, raw, raw, FIRST, LAST),
                List.of(
                    new Table(
                        new Owner(1, raw, raw), true, List.of(new Row(raw, raw, place, place))),
                    new Table(null, false, List.of(new Row(raw, raw, place, null)))),
                List.of(new UnplacedExam(raw, raw, raw, false))));
    assertThat(html).doesNotContain("<C#>", "\"X\"");
    // Title twice, form twice, year, group, specialty, 4 of the first row, 2 of the second, 3
    // unplaced.
    assertThat(html.split(escaped, -1)).hasSize(1 + 16);
  }

  @Test
  void a_group_stays_on_one_printed_page_and_the_long_table_breaks_between_rows() {
    String html = render(List.of());
    String print = html.substring(html.indexOf("@media print {"), html.indexOf("</style>"));
    assertThat(print)
        .contains(
            "table.group { break-inside: avoid; }",
            "table.all { break-inside: auto; }",
            "tr { break-inside: avoid; }",
            "thead { display: table-header-group; }");
  }
}
