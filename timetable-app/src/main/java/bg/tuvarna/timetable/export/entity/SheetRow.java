package bg.tuvarna.timetable.export.entity;

import java.util.List;

/**
 * One subgroup row of one day.
 *
 * @param subgroup subgroup letter
 * @param cells cells starting in this row, left to right
 */
public record SheetRow(String subgroup, List<SheetCell> cells) {

  public SheetRow {
    cells = List.copyOf(cells);
  }
}
