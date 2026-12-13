package bg.tuvarna.timetable.export.entity;

import java.time.DayOfWeek;
import java.util.List;

/**
 * One day of a sheet: one row per subgroup.
 *
 * @param day day
 * @param label Bulgarian day name
 * @param rows subgroup rows
 */
public record SheetDay(DayOfWeek day, String label, List<SheetRow> rows) {

  public SheetDay {
    rows = List.copyOf(rows);
  }
}
