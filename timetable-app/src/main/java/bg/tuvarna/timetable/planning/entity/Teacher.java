package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.util.List;

/**
 * A teacher.
 *
 * @param id teacher id from the perfokarta export
 * @param name full name
 * @param department department name (perfokarta {@code departmentName})
 * @param faculty faculty name (perfokarta {@code facultyName})
 * @param blocked weekly fixed commitments (R11)
 */
public record Teacher(
    String id, String name, String department, String faculty, List<BlockedTime> blocked) {

  public Teacher {
    blocked = List.copyOf(blocked);
  }

  /** A teacher without a known faculty. */
  public Teacher(String id, String name, String department, List<BlockedTime> blocked) {
    this(id, name, department, "", blocked);
  }

  /** True when a class at that time would clash with a fixed commitment. */
  public boolean isBlocked(DayOfWeek day, int startHour, int length) {
    return blocked.stream().anyMatch(b -> b.overlaps(day, startHour, length));
  }

  @Override
  public String toString() {
    return name;
  }
}
