package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import org.jspecify.annotations.Nullable;

/**
 * Where a class starts: a day and the academic hour it starts at.
 *
 * <p>A full-time class repeats every week, so its timeslot has no date. A part-time class (R9) is
 * held on a calendar date; its day is the date's weekday, so the per-day rules and the joins on the
 * day keep working (ADR 0015).
 *
 * @param day teaching day; the weekday of {@code date} when there is a date
 * @param startHour 1-based academic hour (see {@link TimeGrid})
 * @param date the calendar date of a part-time class, or null for the repeating week
 */
public record Timeslot(DayOfWeek day, int startHour, @Nullable LocalDate date) {

  private static final DateTimeFormatter DATE_FORMAT = DateTimeFormatter.ofPattern("dd.MM.yyyy");

  public Timeslot {
    if (date != null && date.getDayOfWeek() != day) {
      throw new IllegalArgumentException(date + " is not a " + day);
    }
  }

  /** A slot of the repeating week. */
  public Timeslot(DayOfWeek day, int startHour) {
    this(day, startHour, null);
  }

  /** A slot on a calendar date (part-time study, R9). */
  public static Timeslot on(LocalDate date, int startHour) {
    return new Timeslot(date.getDayOfWeek(), startHour, date);
  }

  /** True for a slot on a calendar date. */
  public boolean isDated() {
    return date != null;
  }

  /**
   * True when classes in both slots can meet in the same week: two weekly slots always can, two
   * dated slots only on the same date, and a weekly slot meets every date of its weekday (the week
   * repeats, so a part-time class on a Tuesday meets the full-time Tuesday).
   */
  public boolean sameCalendarDay(Timeslot other) {
    return day == other.day && (date == null || other.date == null || date.equals(other.date));
  }

  @Override
  public String toString() {
    String when = date == null ? TimeGrid.dayLabel(day) : DATE_FORMAT.format(date) + " г.";
    return when + " " + TimeGrid.hour(startHour).start();
  }
}
