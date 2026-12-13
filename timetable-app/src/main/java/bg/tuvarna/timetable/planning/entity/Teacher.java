package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.util.List;

/**
 * A teacher.
 *
 * @param id teacher id from the perfokarta export
 * @param name full name
 * @param department department name
 * @param blocked weekly fixed commitments (R11)
 */
public record Teacher(String id, String name, String department, List<BlockedTime> blocked) {

  public Teacher {
    blocked = List.copyOf(blocked);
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
