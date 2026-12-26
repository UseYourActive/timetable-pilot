package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.util.Objects;

/**
 * One hour of a teacher's week as staff entered it (F6).
 *
 * @param day day of the week
 * @param hour academic hour of the time grid (1 to {@link TimeGrid#HOURS_PER_DAY})
 * @param kind impossible, unwanted or preferred
 */
public record AvailabilitySlot(DayOfWeek day, int hour, Availability kind) {

  public AvailabilitySlot {
    Objects.requireNonNull(day, "day");
    Objects.requireNonNull(kind, "kind");
    if (hour < 1 || hour > TimeGrid.HOURS_PER_DAY) {
      throw new IllegalArgumentException("Няма такъв академичен час: " + hour);
    }
  }

  /** The impossible hour as a weekly block, so it counts like an imported commitment (R11). */
  public BlockedTime asBlockedTime() {
    AcademicHour academic = TimeGrid.hour(hour);
    return new BlockedTime(day, academic.start(), academic.end(), BlockedTime.ENTERED_REASON);
  }
}
