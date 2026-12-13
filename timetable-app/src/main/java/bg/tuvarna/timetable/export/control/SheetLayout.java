package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.SheetCell;
import bg.tuvarna.timetable.export.entity.SheetDay;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.export.entity.SheetRow;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.WeekParity;
import java.time.DayOfWeek;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Lays a sheet's classes out on the official grid: days down the side with one row per subgroup,
 * academic hours across. Classes of every subgroup span all rows; overlapping classes in one row
 * (odd and even weeks) share one cell.
 */
public final class SheetLayout {

  private SheetLayout() {}

  public static List<SheetDay> layout(List<SheetEntry> entries, List<String> subgroups) {
    List<String> rows = subgroups.isEmpty() ? List.of("") : subgroups;
    List<SheetDay> days = new ArrayList<>();
    for (DayOfWeek day : TimeGrid.DAYS) {
      days.add(day(day, entries, rows));
    }
    return days;
  }

  /** A cell being built. */
  private static final class Block {
    int start;
    int end;
    final int firstRow;
    final int rowSpan;
    final List<Integer> entries = new ArrayList<>();

    Block(int start, int end, int firstRow, int rowSpan) {
      this.start = start;
      this.end = end;
      this.firstRow = firstRow;
      this.rowSpan = rowSpan;
    }

    boolean overlaps(int otherStart, int otherEnd) {
      return start < otherEnd && otherStart < end;
    }

    boolean covers(int row) {
      return row >= firstRow && row < firstRow + rowSpan;
    }
  }

  private static SheetDay day(DayOfWeek day, List<SheetEntry> entries, List<String> rows) {
    List<Integer> ofDay = new ArrayList<>();
    for (int i = 0; i < entries.size(); i++) {
      if (entries.get(i).day() == day) {
        ofDay.add(i);
      }
    }
    ofDay.sort(Comparator.comparingInt(i -> entries.get(i).startHour()));
    List<Block> blocks = new ArrayList<>();
    // Classes of every subgroup first: they span all rows.
    for (int index : ofDay) {
      SheetEntry entry = entries.get(index);
      if (entry.spansAllSubgroups() || rows.size() == 1) {
        place(blocks, index, entry, 0, rows.size(), true);
      }
    }
    for (int index : ofDay) {
      SheetEntry entry = entries.get(index);
      int row = rows.indexOf(entry.subgroup());
      if (!entry.spansAllSubgroups() && rows.size() > 1) {
        place(blocks, index, entry, Math.max(row, 0), 1, false);
      }
    }
    List<SheetRow> sheetRows = new ArrayList<>();
    for (int r = 0; r < rows.size(); r++) {
      sheetRows.add(new SheetRow(rows.get(r), cells(blocks, r, entries)));
    }
    return new SheetDay(day, TimeGrid.dayLabel(day), sheetRows);
  }

  private static void place(
      List<Block> blocks, int index, SheetEntry entry, int row, int rowSpan, boolean wide) {
    for (Block block : blocks) {
      boolean sameRows = wide ? block.rowSpan == rowSpan : block.covers(row);
      if (sameRows && block.overlaps(entry.startHour(), entry.endHour())) {
        block.entries.add(index);
        // A wide cell never grows (other rows may be filled next to it).
        if (block.rowSpan == rowSpan) {
          block.start = Math.min(block.start, entry.startHour());
          block.end = Math.max(block.end, entry.endHour());
        }
        return;
      }
    }
    Block block = new Block(entry.startHour(), entry.endHour(), row, rowSpan);
    block.entries.add(index);
    blocks.add(block);
  }

  private static List<SheetCell> cells(List<Block> blocks, int row, List<SheetEntry> entries) {
    List<SheetCell> cells = new ArrayList<>();
    int hour = 1;
    while (hour <= TimeGrid.HOURS_PER_DAY) {
      Block found = null;
      for (Block block : blocks) {
        if (block.covers(row) && block.start <= hour && hour < block.end) {
          found = block;
          break;
        }
      }
      if (found == null) {
        cells.add(SheetCell.empty(hour));
        hour++;
        continue;
      }
      int end = Math.min(found.end, TimeGrid.HOURS_PER_DAY + 1);
      if (found.firstRow == row) {
        int start = Math.max(found.start, hour);
        boolean shaded =
            found.entries.stream().allMatch(i -> entries.get(i).parity() == WeekParity.EVEN);
        cells.add(new SheetCell(start, end - start, found.rowSpan, found.entries, shaded));
      }
      hour = end;
    }
    return cells;
  }
}
