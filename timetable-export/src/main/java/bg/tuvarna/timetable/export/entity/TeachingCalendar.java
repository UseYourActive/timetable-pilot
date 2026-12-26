package bg.tuvarna.timetable.export.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.List;
import java.util.Set;

/**
 * Turns the teaching weeks of a class into calendar dates (ticket #40). Week 1 is the week (Monday
 * to Sunday) that holds the first teaching day, as the settings define it.
 *
 * @param termStart first teaching day of the semester
 * @param holidays free dates: no class takes place on them
 */
public record TeachingCalendar(LocalDate termStart, Set<LocalDate> holidays) {

  public TeachingCalendar {
    holidays = Set.copyOf(holidays);
  }

  /** The date of the given day in the given teaching week (1-based). */
  public LocalDate dateOf(int week, DayOfWeek day) {
    if (week < 1) {
      throw new IllegalArgumentException("Invalid teaching week " + week);
    }
    return termStart
        .with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        .plusWeeks(week - 1L)
        .with(TemporalAdjusters.nextOrSame(day));
  }

  /**
   * The dates on which a weekly class takes place: one per week, without the holidays and without
   * the days of week 1 before the first teaching day.
   */
  public List<LocalDate> dates(DayOfWeek day, List<Integer> weeks) {
    return weeks.stream().map(week -> dateOf(week, day)).filter(this::isTeachingDay).toList();
  }

  /** True when classes can take place on the date: from the first teaching day, not a holiday. */
  public boolean isTeachingDay(LocalDate date) {
    return !date.isBefore(termStart) && !holidays.contains(date);
  }
}
