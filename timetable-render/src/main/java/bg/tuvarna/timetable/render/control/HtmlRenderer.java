package bg.tuvarna.timetable.render.control;

import bg.tuvarna.timetable.api.model.AcademicHour;
import bg.tuvarna.timetable.api.model.LessonType;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.SheetCell;
import bg.tuvarna.timetable.api.model.SheetDay;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.api.model.SheetRow;
import bg.tuvarna.timetable.api.model.TimeGrid;
import java.time.LocalTime;
import java.util.List;
import java.util.Objects;

/**
 * Renders the contract's sheets as a standalone HTML document in the official layout. Shared by the
 * server (filtered exports) and the export service (stored files), ADR 0009.
 */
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

  /** Value of {@link SheetEntry#getSubgroup()} for a class that spans every subgroup. */
  public static final String ALL_SUBGROUPS = "*";

  /**
   * One HTML document with every sheet, in order.
   *
   * @param sheets the sheets, as {@code GET /api/timetables/{id}/sheets} returns them
   * @param grid the academic hours, as {@code GET /api/time-grid} returns them
   */
  public static String render(List<Sheet> sheets, TimeGrid grid) {
    StringBuilder html = new StringBuilder(64 * 1024);
    html.append("<!DOCTYPE html>\n<html lang=\"bg\">\n<head>\n<meta charset=\"UTF-8\">\n")
        .append("<title>Broken export (temporary, #82)</title>\n<style>")
        .append(STYLE)
        .append("</style>\n</head>\n<body>\n");
    if (sheets.isEmpty()) {
      html.append("<p>Няма разписи, отговарящи на търсенето.</p>\n");
    }
    for (Sheet sheet : sheets) {
      html.append(sheet(sheet, hours(sheet, grid)));
    }
    return html.append("</body>\n</html>\n").toString();
  }

  /**
   * The column labels of a sheet: a part-time sheet (its days carry dates) uses the part-time
   * labels of the grid, with the break at 13:15–14:00 as on the official part-time sheets.
   */
  static List<AcademicHour> hours(Sheet sheet, TimeGrid grid) {
    List<AcademicHour> partTime = grid.getPartTimeHours();
    return partTime != null && !partTime.isEmpty() && isPartTime(sheet)
        ? partTime
        : grid.getHours();
  }

  /** True for a part-time sheet, whose rows are dates (R9). */
  static boolean isPartTime(Sheet sheet) {
    return sheet.getDays().stream().anyMatch(day -> day.getDate() != null);
  }

  static String sheet(Sheet sheet, List<AcademicHour> hours) {
    StringBuilder html = new StringBuilder();
    html.append("<section class=\"sheet\">\n<table class=\"grid\">\n");
    html.append(colgroup(hours.size()));
    html.append(header(sheet));
    html.append("<tr><th>ден/час</th>");
    for (AcademicHour hour : hours) {
      html.append("<th class=\"hour\">")
          .append(time(LocalTime.parse(hour.getStart())))
          .append(" - ")
          .append(time(LocalTime.parse(hour.getEnd())))
          .append("</th>");
    }
    html.append("</tr>\n");
    for (SheetDay day : sheet.getDays()) {
      List<SheetRow> rows = day.getRows();
      for (int r = 0; r < rows.size(); r++) {
        html.append(r == 0 ? "<tr class=\"day-start\">" : "<tr>");
        if (r == 0) {
          html.append("<td class=\"day\" rowspan=\"")
              .append(rows.size())
              .append("\">")
              .append(esc(day.getLabel()))
              .append("</td>");
        }
        for (SheetCell cell : rows.get(r).getCells()) {
          html.append(cell(cell, sheet));
        }
        html.append("</tr>\n");
      }
    }
    html.append("</table>\n");
    if (!sheet.getElectives().isEmpty()) {
      html.append("<div class=\"electives\"><b>Курсови проекти:</b> ")
          .append(esc(String.join("; ", sheet.getElectives())))
          .append("</div>\n");
    }
    if (!sheet.getNotes().isEmpty()) {
      html.append("<div class=\"notes\">Забележка:<ol>");
      sheet.getNotes().forEach(note -> html.append("<li>").append(esc(note)).append("</li>"));
      html.append("</ol></div>\n");
    }
    return html.append("</section>\n").toString();
  }

  private static String colgroup(int hours) {
    StringBuilder html = new StringBuilder("<colgroup><col style=\"width:70px\">");
    for (int i = 0; i < hours; i++) {
      html.append("<col>");
    }
    return html.append("</colgroup>\n").toString();
  }

  private static String header(Sheet sheet) {
    String specialty = sheet.getSpecialtyShort();
    String language =
        "BULGARIAN".equals(sheet.getLanguage()) ? "" : " (" + sheet.getLanguage() + ")";
    if (isPartTime(sheet)) {
      return partTimeHeader(sheet, specialty + language);
    }
    return "<tr class=\"head\"><td colspan=\"2\" class=\"big\">"
        + esc(sheet.getAcademicYear())
        + "</td><td colspan=\"2\" class=\"big\">"
        + esc(sheet.getSemester())
        + "</td><td colspan=\"6\" rowspan=\"2\" class=\"title\">РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ</td>"
        + "<td class=\"big\">"
        + esc(Objects.toString(sheet.getCourseRoman(), ""))
        + "</td><td class=\"big\">"
        + esc(sheet.getStream().isBlank() ? "—" : sheet.getStream())
        + "</td><td class=\"big\" title=\""
        + esc(sheet.getSpecialty())
        + "\">"
        + esc(specialty + language)
        + "</td><td class=\"big\">"
        + esc(sheet.getGroup())
        + "</td></tr>\n"
        + "<tr class=\"head\"><td colspan=\"2\" class=\"label\">учебна година</td>"
        + "<td colspan=\"2\" class=\"label\">семестър</td><td class=\"label\">курс</td>"
        + "<td class=\"label\">поток</td><td class=\"label\">спец.</td>"
        + "<td class=\"label\">група</td></tr>\n";
  }

  /** The official part-time header: no stream cell, the specialty over two columns. */
  private static String partTimeHeader(Sheet sheet, String specialty) {
    return "<tr class=\"head\"><td colspan=\"2\" class=\"big\">"
        + esc(sheet.getAcademicYear())
        + "</td><td colspan=\"2\" class=\"big\">"
        + esc(sheet.getSemester())
        + "</td><td colspan=\"6\" rowspan=\"2\" class=\"title\">РАЗПИС НА УЧЕБНИТЕ ЗАНЯТИЯ</td>"
        + "<td class=\"big\">"
        + esc(Objects.toString(sheet.getCourseRoman(), ""))
        + "</td><td colspan=\"2\" class=\"big\" title=\""
        + esc(sheet.getSpecialty())
        + "\">"
        + esc(specialty)
        + "</td><td class=\"big\">"
        + esc(sheet.getGroup())
        + "</td></tr>\n"
        + "<tr class=\"head\"><td colspan=\"2\" class=\"label\">учебна година</td>"
        + "<td colspan=\"2\" class=\"label\">семестър</td><td class=\"label\">курс</td>"
        + "<td colspan=\"2\" class=\"label\">спец.</td>"
        + "<td class=\"label\">група</td></tr>\n";
  }

  private static String cell(SheetCell cell, Sheet sheet) {
    StringBuilder html = new StringBuilder("<td class=\"cell");
    if (Boolean.TRUE.equals(cell.getShaded())) {
      html.append(" shaded");
    }
    html.append('"');
    if (cell.getColSpan() > 1) {
      html.append(" colspan=\"").append(cell.getColSpan()).append('"');
    }
    if (cell.getRowSpan() > 1) {
      html.append(" rowspan=\"").append(cell.getRowSpan()).append('"');
    }
    html.append('>');
    for (int index : cell.getEntries()) {
      html.append(entry(sheet.getEntries().get(index)));
    }
    return html.append("</td>").toString();
  }

  /** "л. КМИ / Р. Радков / 608 Е" for lectures; "1а) л.у. СИС - 302 ТВ" for exercises. */
  public static String entry(SheetEntry entry) {
    String weeks = weeksLabel(entry);
    if (entry.getType() == LessonType.LECTURE) {
      return "<div class=\"entry lecture\" title=\""
          + esc(entry.getSubject())
          + "\">"
          + weeks
          + esc(entry.getTypeLabel() + " " + entry.getSubjectShort())
          + "<span class=\"teacher\">"
          + esc(entry.getTeacher())
          + "</span><span class=\"room\">"
          + esc(entry.getRoom())
          + "</span></div>";
    }
    String prefix =
        ALL_SUBGROUPS.equals(entry.getSubgroup()) ? "" : esc(entry.getSubgroup()) + ") ";
    return "<div class=\"entry exercise\" title=\""
        + esc(entry.getSubject() + " – " + entry.getTeacher())
        + "\">"
        + weeks
        + prefix
        + esc(entry.getTypeLabel() + " " + entry.getSubjectShort() + " - " + entry.getRoom())
        + "</div>";
  }

  private static String weeksLabel(SheetEntry entry) {
    if (entry.getWeeks().isEmpty()) {
      return "";
    }
    return "<span class=\"weeks\">(" + esc(entry.getWeeks()) + ")</span> ";
  }

  private static String time(LocalTime time) {
    return time.getHour() + "<sup>" + String.format("%02d", time.getMinute()) + "</sup>";
  }

  /** Escapes text for HTML content and attribute values. */
  public static String esc(String value) {
    return value
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;");
  }
}
