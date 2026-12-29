package bg.tuvarna.timetable.export.entity;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * The dates on which the weekly classes of one timetable are not held (F2), only those that apply
 * to it.
 *
 * @param byLesson the dates of a class by its id, each under its teaching week
 */
public record CancelledDates(Map<String, Map<Integer, LocalDate>> byLesson) {

  public CancelledDates {
    byLesson = Map.copyOf(byLesson);
  }

  /** Every class is held on all its dates. */
  public static CancelledDates none() {
    return new CancelledDates(Map.of());
  }

  /**
   * The sheets with these dates on their classes. A class gets only the dates in its own weeks: the
   * sheets of a joined class differ in them when the term of one group is shorter (R2, R3).
   */
  public List<Sheet> mark(List<Sheet> sheets) {
    if (byLesson.isEmpty()) {
      return sheets;
    }
    return sheets.stream()
        .map(sheet -> sheet.withEntries(sheet.entries().stream().map(this::mark).toList()))
        .toList();
  }

  private SheetEntry mark(SheetEntry entry) {
    Map<Integer, LocalDate> dates = byLesson.get(entry.lessonId());
    if (dates == null) {
      return entry;
    }
    return entry.withCancelledDates(
        entry.weekNumbers().stream().map(dates::get).filter(Objects::nonNull).toList());
  }
}
