package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;

/** Teaching weeks of the full-time term on the calendar. */
public final class TermCalendar {

  private TermCalendar() {}

  /**
   * The teaching week of a date: week 1 is the Monday-to-Sunday week that holds {@code termStart};
   * 0 for a date before the term starts.
   */
  public static int week(LocalDate termStart, LocalDate date) {
    if (date.isBefore(termStart)) {
      return 0;
    }
    LocalDate monday = termStart.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    return (int) (ChronoUnit.DAYS.between(monday, date) / 7) + 1;
  }
}
