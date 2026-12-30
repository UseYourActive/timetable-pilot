package bg.tuvarna.timetable.render.control;

import static bg.tuvarna.timetable.render.control.HtmlRenderer.esc;

import bg.tuvarna.timetable.render.entity.ExamDocument;
import bg.tuvarna.timetable.render.entity.ExamDocument.Heading;
import bg.tuvarna.timetable.render.entity.ExamDocument.Owner;
import bg.tuvarna.timetable.render.entity.ExamDocument.Place;
import bg.tuvarna.timetable.render.entity.ExamDocument.Row;
import bg.tuvarna.timetable.render.entity.ExamDocument.Table;
import bg.tuvarna.timetable.render.entity.ExamDocument.UnplacedExam;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * Renders an exam schedule as a standalone HTML document laid out like the official exam pages
 * (data/umo/exams/html.tar.gz): a small table per group, ready to publish or print (F12).
 */
public final class ExamHtmlRenderer {

  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd.MM.yyyy");

  private static final String STYLE =
      """
      body { font-family: Arial, sans-serif; margin: 16px auto; max-width: 900px; color: #000; }
      header { text-align: center; margin-bottom: 24px; }
      header h1 { font-size: 26px; font-weight: normal; margin: 0 0 4px; }
      header p { margin: 2px 0; }
      table { border-collapse: collapse; width: 100%; margin-bottom: 28px; }
      th, td { border: 1px solid #538dd5; padding: 2px 6px; font-size: 13px; text-align: center; }
      th { background: #c5d9f1; }
      thead .owner td { font-weight: bold; }
      td.text { text-align: left; }
      h2 { font-size: 18px; text-align: center; }
      @media print {
        body { margin: 0; max-width: none; }
        th { print-color-adjust: exact; }
        thead { display: table-header-group; }
        tr { break-inside: avoid; }
        table.group { break-inside: avoid; }
        table.all { break-inside: auto; }
      }
      """;

  private static final String PLACE_COLUMNS = "<th>Дата</th><th>Зала</th><th>Час</th>";

  private ExamHtmlRenderer() {}

  /** One HTML document with every table, in order, and the unplaced exams at the end. */
  public static String render(ExamDocument document) {
    Heading heading = document.heading();
    StringBuilder html = new StringBuilder(64 * 1024);
    html.append("<!DOCTYPE html>\n<html lang=\"bg\">\n<head>\n<meta charset=\"UTF-8\">\n<title>")
        .append(esc(heading.title() + " – " + heading.studyForm()))
        .append("</title>\n<style>")
        .append(STYLE)
        .append("</style>\n</head>\n<body>\n")
        .append(heading(heading));
    if (document.tables().isEmpty() && document.unplaced().isEmpty()) {
      html.append("<p>Няма изпити, отговарящи на търсенето.</p>\n");
    }
    document.tables().forEach(table -> html.append(table(table)));
    if (!document.unplaced().isEmpty()) {
      html.append(unplaced(document.unplaced()));
    }
    return html.append("</body>\n</html>\n").toString();
  }

  private static String heading(Heading heading) {
    String year = heading.academicYear();
    return "<header>\n<h1>"
        + esc(heading.title())
        + "</h1>\n<p>"
        + esc(heading.studyForm())
        + "</p>\n"
        + (year == null ? "" : "<p>" + esc(year) + "</p>\n")
        + "<p>"
        + DAY.format(heading.firstDay())
        + " – "
        + DAY.format(heading.lastDay())
        + " г.</p>\n</header>\n";
  }

  private static String table(Table table) {
    Owner owner = table.owner();
    StringBuilder html = new StringBuilder();
    if (owner == null) {
      html.append("<table class=\"all\">\n<thead>\n<tr><th>№</th><th>Преподавател</th>")
          .append(PLACE_COLUMNS)
          .append("</tr>\n");
    } else {
      html.append("<table class=\"group\">\n<thead>\n")
          .append(owner(owner, table.resitColumns() ? 8 : 5))
          .append(columns(table.resitColumns()));
    }
    html.append("</thead>\n<tbody>\n");
    int number = 0;
    for (Row row : table.rows()) {
      number++;
      html.append("<tr>");
      if (owner == null) {
        html.append("<td>").append(number).append("</td>");
      } else {
        html.append(text(row.discipline()));
      }
      html.append(text(row.examiners())).append(place(row.place()));
      if (table.resitColumns()) {
        html.append(place(row.resit()));
      }
      html.append("</tr>\n");
    }
    return html.append("</tbody>\n</table>\n").toString();
  }

  /** The labels and values above the columns; the specialty takes the width that is left. */
  private static String owner(Owner owner, int width) {
    String group = owner.group();
    String specialtySpan = " colspan=\"" + (width - (group == null ? 1 : 2)) + "\">";
    return "<tr><th>Курс</th>"
        + (group == null ? "" : "<th>Група</th>")
        + "<th"
        + specialtySpan
        + "Специалност</th></tr>\n<tr class=\"owner\"><td>"
        + owner.course()
        + "</td>"
        + (group == null ? "" : "<td>" + esc(group) + "</td>")
        + "<td"
        + specialtySpan
        + esc(owner.specialty())
        + "</td></tr>\n";
  }

  private static String columns(boolean resits) {
    if (!resits) {
      return "<tr><th>Дисциплина</th><th>Преподавател</th>" + PLACE_COLUMNS + "</tr>\n";
    }
    return "<tr><th rowspan=\"2\">Дисциплина</th><th rowspan=\"2\">Преподавател</th>"
        + "<th colspan=\"3\">Редовна сесия</th><th colspan=\"3\">Поправителна сесия</th></tr>\n<tr>"
        + PLACE_COLUMNS
        + PLACE_COLUMNS
        + "</tr>\n";
  }

  private static String place(@Nullable Place place) {
    if (place == null) {
      return "<td></td><td></td><td></td>";
    }
    return "<td>"
        + DAY.format(place.date())
        + "</td><td>"
        + esc(place.room())
        + "</td><td>"
        + hour(place.start())
        + "</td>";
  }

  /** The hour as on the official page: 9, or 9:30 when it is not a full hour. */
  private static String hour(LocalTime start) {
    return start.getMinute() == 0
        ? String.valueOf(start.getHour())
        : String.format("%d:%02d", start.getHour(), start.getMinute());
  }

  private static String unplaced(List<UnplacedExam> exams) {
    StringBuilder html =
        new StringBuilder("<section>\n<h2>Неразпределени изпити</h2>\n<table class=\"unplaced\">\n")
            .append("<thead>\n<tr><th>Дисциплина</th><th>Преподавател</th><th>Групи</th></tr>\n")
            .append("</thead>\n<tbody>\n");
    for (UnplacedExam exam : exams) {
      html.append("<tr>")
          .append(text(exam.discipline() + (exam.resit() ? " (поправителен)" : "")))
          .append(text(exam.examiners()))
          .append(text(exam.groups()))
          .append("</tr>\n");
    }
    return html.append("</tbody>\n</table>\n</section>\n").toString();
  }

  private static String text(String value) {
    return "<td class=\"text\">" + esc(value) + "</td>";
  }
}
