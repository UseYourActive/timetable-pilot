package bg.tuvarna.timetable.planning.entity;

import java.time.LocalDate;
import java.time.LocalTime;

/**
 * A teacher's one-off commitment on a calendar date. The weekly timetable is not changed for it:
 * the classes it overlaps need a substitute teacher that day. A part-time class has a date itself,
 * so it is planned around the commitment (R11).
 *
 * @param teacherId teacher id
 * @param date the date
 * @param from start time
 * @param to end time (exclusive)
 * @param reason what the commitment is
 */
public record DatedAbsence(
    String teacherId, LocalDate date, LocalTime from, LocalTime to, String reason) {

  /**
   * True when a part-time class of {@code length} hours starting at {@code startHour} on {@code
   * onDate} overlaps; the hours are those of the part-time grid (R9).
   */
  public boolean overlaps(LocalDate onDate, int startHour, int length) {
    return date.equals(onDate)
        && TimeGrid.partTimeHours().stream()
            .filter(hour -> hour.index() >= startHour && hour.index() < startHour + length)
            .anyMatch(hour -> hour.overlaps(from, to));
  }
}
