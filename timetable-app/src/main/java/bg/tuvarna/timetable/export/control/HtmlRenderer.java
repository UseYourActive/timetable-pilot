package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetCell;
import bg.tuvarna.timetable.export.entity.SheetDay;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.export.entity.SheetRow;
import bg.tuvarna.timetable.planning.entity.AcademicHour;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import java.time.LocalTime;
import java.util.List;

/** Renders sheets as a standalone HTML document in the official layout. */
public final class HtmlRenderer {

  private static final String STYLE =
      """
      body { font-family: 'Times New Roman', Times, serif; margin: 16px; color: #000; }
      .sheet { margin: 0 auto 40px; page-break-after: always; max-width: 1100px; }
      table { border-collapse: collapse; width: 100%; table-layout: fixed; }
      td, th { border: 1px solid #000; text-align: center; vertical-align: middle; padding: 2px; font-size: 12px; }
      .head td { border-width: 1.5px; }
      .head .big { font-size: 18px; font-weight: bold; font-style: italic; }
      .head .title { font-size: 18px; font-weight: bold; }
      .head .label { font-size: 11px; border-top: none; }
      th.hour { font-weight: normal; font-size: 11px; white-space: nowrap; }
      th.hour sup { font-size: 8px; }
      td.day { width: 70px; font-size: 11px; }
      tr.day-start td { border-top: 2px solid #000; }
      td.cell.shaded { background: #c0c0c0; }
      .lecture { font-weight: bold; }
      .lecture .teacher, .lecture .room { display: block; margin-top: 4px; }
      .exercise { font-style: italic; }
      .weeks { font-style: normal; }
      .entry + .entry { border-top: 1px dotted #555; margin-top: 2px; padding-top: 2px; }
      .electives { margin-top: 6px; font-size: 12px; }
      .notes { margin-top: 6px; font-size: 12px; }
      .notes ol { margin: 0; }
      """;

  private HtmlRenderer() {}

  public static String render(List<Sheet> sheets) {
    StringBuilder html = new StringBuilder(64 * 1024);
    html.append("<!DOCTYPE html>\n<html lang=\"bg\">\n<head>\n<meta charset=\"UTF-8\">\n")
        .append("<title>Разпис на учебните занятия</title>\n<style>")
        .append(STYLE)
        .append("</style>\n</head>\n<body>\n");
    if (sheets.isEmpty()) {
      html.append("<p>Няма разписи, отговарящи на търсенето.</p>\n");
    }
    for (Sheet sheet : sheets) {
      html.append(sheet(sheet));
    }
    return html.append("</body>\n</html>\n").toString();
  }

  static String sheet(Sheet sheet) {
    StringBuilder html = new StringBuilder();
    html.append("<section class=\"sheet\">\n<table class=\"grid\">\n");
    html.append(colgroup());
    html.append(header(sheet));
    html.append("<tr><th>ден/час</th>");
    for (AcademicHour hour : TimeGrid.hours()) {
      html.append("<th class=\"hour\">")
          .append(time(hour.start()))
          .append(" - ")
          .append(time(hour.end()))
          .append("</th>");
    }
    html.append("</tr>\n");
    for (SheetDay day : sheet.days()) {
      List<SheetRow> rows = day.rows();
      for (int r = 0; r < rows.size(); r++) {
        html.append(r == 0 ? "<tr class=\"day-start\">" : "<tr>");
        if (r == 0) {
          html.append("<td class=\"day\" rowspan=\"")
              .append(rows.size())
              .append("\">")
              .append(esc(day.label()))
              .append("</td>");
        }
        for (SheetCell cell : rows.get(r).cells()) {
          html.append(cell(cell, sheet));
        }
        html.append("</tr>\n");
      }
    }
    html.append("</table>\n");
    if (!sheet.electives().isEmpty()) {
      html.append("<div class=\"electives\"><b>Курсови проекти:</b> ")
          .append(esc(String.join("; ", sheet.electives())))
          .append("</div>\n");
    }
    if (!sheet.notes().isEmpty()) {
      html.append("<div class=\"notes\">Забележка:<ol>");
      sheet.notes().forEach(note -> html.append("<li>").append(esc(note)).append("</li>"));
      html.append("</ol></div>\n");
    }
    return html.append("</section>\n").toString();
  }

  private static String colgroup() {
    StringBuilder html = new StringBuilder("<colgroup><col style=\"width:70px\">");
    for (int i = 0; i < TimeGrid.HOURS_PER_DAY; i++) {
      html.append("<col>");
    }
    return html.append("</colgroup>\n").toString();
  }

  private static String header(Sheet sheet) {
    String specialty = sheet.specialtyShort();
    String language = "BULGARIAN".equals(sheet.language()) ? "" : " (" + sheet.language() + ")";
    return "<tr class=\"head\"><td colspan=\"2\" class=\"big\">"
        + esc(sheet.academicYear())
        + "</td><td colspan=\"2\" class=\"big\">"
        + esc(sheet.semester())
        + "</td><td colspan=\"6\" rowspan=\"2\" class=\"title\">РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ</td>"
        + "<td class=\"big\">"
        + esc(sheet.courseRoman())
        + "</td><td class=\"big\">"
        + esc(sheet.stream().isBlank() ? "—" : sheet.stream())
        + "</td><td class=\"big\" title=\""
        + esc(sheet.specialty())
        + "\">"
        + esc(specialty + language)
        + "</td><td class=\"big\">"
        + esc(sheet.group())
        + "</td></tr>\n"
        + "<tr class=\"head\"><td colspan=\"2\" class=\"label\">учебна година</td>"
        + "<td colspan=\"2\" class=\"label\">семестър</td><td class=\"label\">курс</td>"
        + "<td class=\"label\">поток</td><td class=\"label\">спец.</td>"
        + "<td class=\"label\">група</td></tr>\n";
  }

  private static String cell(SheetCell cell, Sheet sheet) {
    StringBuilder html = new StringBuilder("<td class=\"cell");
    if (cell.shaded()) {
      html.append(" shaded");
    }
    html.append('"');
    if (cell.colSpan() > 1) {
      html.append(" colspan=\"").append(cell.colSpan()).append('"');
    }
    if (cell.rowSpan() > 1) {
      html.append(" rowspan=\"").append(cell.rowSpan()).append('"');
    }
    html.append('>');
    for (int index : cell.entries()) {
      html.append(entry(sheet.entries().get(index)));
    }
    return html.append("</td>").toString();
  }

  /** "л. КМИ / Р. Радков / 608 Е" for lectures; "1а) л.у. СИС - 302 ТВ" for exercises. */
  static String entry(SheetEntry entry) {
    String weeks = weeksLabel(entry);
    if (entry.type() == LessonType.LECTURE) {
      return "<div class=\"entry lecture\" title=\""
          + esc(entry.subject())
          + "\">"
          + weeks
          + esc(entry.type().label() + " " + entry.subjectShort())
          + "<span class=\"teacher\">"
          + esc(entry.teacher())
          + "</span><span class=\"room\">"
          + esc(entry.room())
          + "</span></div>";
    }
    String prefix = entry.spansAllSubgroups() ? "" : esc(entry.subgroup()) + ") ";
    return "<div class=\"entry exercise\" title=\""
        + esc(entry.subject() + " – " + entry.teacher())
        + "\">"
        + weeks
        + prefix
        + esc(entry.type().label() + " " + entry.subjectShort() + " - " + entry.room())
        + "</div>";
  }

  private static String weeksLabel(SheetEntry entry) {
    if (entry.weeks().isEmpty()) {
      return "";
    }
    return "<span class=\"weeks\">(" + esc(entry.weeks()) + ")</span> ";
  }

  private static String time(LocalTime time) {
    return time.getHour() + "<sup>" + String.format("%02d", time.getMinute()) + "</sup>";
  }

  static String esc(String value) {
    return value
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;");
  }
}
