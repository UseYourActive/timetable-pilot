package bg.tuvarna.timetable.export.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * One day of a sheet: one row per subgroup.
 *
 * @param day day
 * @param label Bulgarian day name
 * @param rows subgroup rows
 * @param date the date of a day of a part-time sheet (R9), null on a weekly sheet
 * @param holiday a free day of a part-time sheet, shaded grey
 */
public record SheetDay(
    DayOfWeek day, String label, List<SheetRow> rows, @Nullable LocalDate date, boolean holiday) {

  /** A weekday of a weekly sheet. */
  public SheetDay(DayOfWeek day, String label, List<SheetRow> rows) {
    this(day, label, rows, null, false);
  }

  public SheetDay {
    rows = List.copyOf(rows);
  }
}
