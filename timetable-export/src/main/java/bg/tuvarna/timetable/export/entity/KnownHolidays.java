package bg.tuvarna.timetable.export.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.MonthDay;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

/**
 * The official holidays of Bulgaria (Labour Code, art. 154) that fall in a teaching year: no class
 * takes place on them. A fixed holiday on a Saturday or Sunday frees the next working day(s), as
 * the Labour Code says (not 1 November, a free day of education only); Easter (Orthodox) frees
 * Friday to Monday. The academic calendar ticket adds the university's own free days.
 */
public final class KnownHolidays {

  /** Fixed-date holidays; 1 November is a free day for schools and universities. */
  static final List<MonthDay> FIXED =
      List.of(
          MonthDay.of(1, 1),
          MonthDay.of(3, 3),
          MonthDay.of(5, 1),
          MonthDay.of(5, 6),
          MonthDay.of(5, 24),
          MonthDay.of(9, 6),
          MonthDay.of(9, 22),
          MonthDay.of(11, 1),
          MonthDay.of(12, 24),
          MonthDay.of(12, 25),
          MonthDay.of(12, 26));

  /** Free for schools and universities only, so it is not moved to a Monday. */
  static final MonthDay EDUCATION_DAY = MonthDay.of(11, 1);

  private KnownHolidays() {}

  /** The holidays of the given calendar year. */
  public static Set<LocalDate> of(int year) {
    Set<LocalDate> days = new TreeSet<>();
    for (MonthDay fixed : FIXED) {
      days.add(fixed.atYear(year));
    }
    for (MonthDay fixed : FIXED) {
      LocalDate date = fixed.atYear(year);
      if (isWeekend(date) && !fixed.equals(EDUCATION_DAY)) {
        LocalDate moved = date;
        while (isWeekend(moved) || days.contains(moved)) {
          moved = moved.plusDays(1);
        }
        days.add(moved);
      }
    }
    LocalDate easter = orthodoxEaster(year);
    for (int offset = -2; offset <= 1; offset++) {
      days.add(easter.plusDays(offset));
    }
    return days;
  }

  /** The holidays of the years from the one of {@code from} to the one after it. */
  public static Set<LocalDate> around(LocalDate from) {
    Set<LocalDate> days = new TreeSet<>(of(from.getYear()));
    days.addAll(of(from.getYear() + 1));
    return days;
  }

  /** Orthodox Easter Sunday in the Gregorian calendar (Meeus' Julian algorithm). */
  static LocalDate orthodoxEaster(int year) {
    int a = year % 4;
    int b = year % 7;
    int c = year % 19;
    int d = (19 * c + 15) % 30;
    int e = (2 * a + 4 * b - d + 34) % 7;
    int month = (d + e + 114) / 31;
    int day = (d + e + 114) % 31 + 1;
    int julianToGregorian = year / 100 - year / 400 - 2;
    return LocalDate.of(year, month, day).plusDays(julianToGregorian);
  }

  private static boolean isWeekend(LocalDate date) {
    return date.getDayOfWeek() == DayOfWeek.SATURDAY || date.getDayOfWeek() == DayOfWeek.SUNDAY;
  }
}
