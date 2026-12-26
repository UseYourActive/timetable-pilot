package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalTime;

/**
 * A weekly fixed commitment of a teacher, such as a council meeting (R11).
 *
 * @param day day of the week
 * @param from start time
 * @param to end time (exclusive)
 * @param reason what the commitment is
 */
public record BlockedTime(DayOfWeek day, LocalTime from, LocalTime to, String reason) {

  /** Reason of an hour staff marked as impossible for the teacher (F6). */
  public static final String ENTERED_REASON = "Невъзможно (въведено от учебен отдел)";

  /** True when staff entered this block, rather than the import. */
  public boolean entered() {
    return ENTERED_REASON.equals(reason);
  }

  /**
   * True when a class of {@code length} hours starting at {@code startHour} on {@code onDay}
   * overlaps.
   */
  public boolean overlaps(DayOfWeek onDay, int startHour, int length) {
    if (day != onDay) {
      return false;
    }
    for (int hour = startHour;
        hour < startHour + length && hour <= TimeGrid.HOURS_PER_DAY;
        hour++) {
      if (TimeGrid.hour(hour).overlaps(from, to)) {
        return true;
      }
    }
    return false;
  }
}
