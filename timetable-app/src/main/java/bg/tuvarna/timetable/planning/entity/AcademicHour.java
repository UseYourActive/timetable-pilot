package bg.tuvarna.timetable.planning.entity;

import java.time.LocalTime;

/**
 * One 45-minute academic hour of the teaching day.
 *
 * @param index 1-based position in the day
 * @param start start time
 * @param end end time
 * @param period the period (usually a pair of hours) the hour belongs to
 */
public record AcademicHour(int index, LocalTime start, LocalTime end, int period) {

  /** True when this hour overlaps the half-open interval {@code [from, to)}. */
  public boolean overlaps(LocalTime from, LocalTime to) {
    return start.isBefore(to) && from.isBefore(end);
  }
}
