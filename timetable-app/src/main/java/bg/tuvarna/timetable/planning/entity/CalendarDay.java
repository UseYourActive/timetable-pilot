package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;

/**
 * The day the per-day rules (R6, R7, R13) count a class in: a weekday of the repeating week, or a
 * calendar date for a part-time class (R9). Classes on two Tuesdays of the part-time period are on
 * different days; a full-time Tuesday is a third one.
 *
 * @param day the weekday
 * @param date the calendar date, or null for the repeating week
 */
public record CalendarDay(DayOfWeek day, @Nullable LocalDate date) {

  /** The day of a timeslot. */
  public static CalendarDay of(Timeslot slot) {
    return new CalendarDay(slot.day(), slot.date());
  }

  /** The weekday label, such as "понеделник", or the date as on the part-time sheets. */
  @Override
  public String toString() {
    return date == null
        ? TimeGrid.dayLabel(day)
        : date.format(java.time.format.DateTimeFormatter.ofPattern("dd.MM.yyyy")) + " г.";
  }
}
