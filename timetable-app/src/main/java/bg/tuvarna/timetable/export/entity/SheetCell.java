package bg.tuvarna.timetable.export.entity;

import java.util.List;

/**
 * One table cell of the sheet grid.
 *
 * @param startHour first academic hour
 * @param colSpan hours covered
 * @param rowSpan subgroup rows covered
 * @param entries indexes into the sheet's entries; empty for an empty cell
 * @param shaded even-week classes are shaded grey
 */
public record SheetCell(
    int startHour, int colSpan, int rowSpan, List<Integer> entries, boolean shaded) {

  public SheetCell {
    entries = List.copyOf(entries);
  }

  public static SheetCell empty(int hour) {
    return new SheetCell(hour, 1, 1, List.of(), false);
  }
}
