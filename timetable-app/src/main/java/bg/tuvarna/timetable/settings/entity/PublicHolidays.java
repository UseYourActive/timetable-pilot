package bg.tuvarna.timetable.settings.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.MonthDay;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * The official holidays of Bulgaria (Labour Code, art. 154) of one calendar year, offered to staff
 * as the start of the academic calendar. A fixed holiday on a Saturday or Sunday frees the next
 * working day that is not already free (not 1 November, a free day of education only); Orthodox
 * Easter frees Friday to Monday.
 */
public final class PublicHolidays {

  /** Fixed-date holidays with their names; 1 November is a free day for education. */
  static final Map<MonthDay, String> FIXED = fixed();

  /** Free for schools and universities only, so it is not moved to a Monday. */
  static final MonthDay EDUCATION_DAY = MonthDay.of(11, 1);

  private PublicHolidays() {}

  private static Map<MonthDay, String> fixed() {
    Map<MonthDay, String> days = new LinkedHashMap<>();
    days.put(MonthDay.of(1, 1), "Нова година");
    days.put(MonthDay.of(3, 3), "Ден на Освобождението на България");
    days.put(MonthDay.of(5, 1), "Ден на труда");
    days.put(MonthDay.of(5, 6), "Гергьовден");
    days.put(MonthDay.of(5, 24), "Ден на светите братя Кирил и Методий");
    days.put(MonthDay.of(9, 6), "Ден на Съединението");
    days.put(MonthDay.of(9, 22), "Ден на Независимостта");
    days.put(MonthDay.of(11, 1), "Ден на народните будители");
    days.put(MonthDay.of(12, 24), "Бъдни вечер");
    days.put(MonthDay.of(12, 25), "Коледа");
    days.put(MonthDay.of(12, 26), "Коледа");
    return Map.copyOf(days);
  }

  /** The free days of the year, one entry per date, sorted; a date of two holidays names both. */
  public static List<NonTeachingDay> of(int year) {
    Map<LocalDate, String> days = new TreeMap<>();
    LocalDate easter = orthodoxEaster(year);
    add(days, easter.minusDays(2), "Разпети петък");
    add(days, easter.minusDays(1), "Велика събота");
    add(days, easter, "Великден");
    add(days, easter.plusDays(1), "Велики понеделник");
    Map<LocalDate, String> fixed = new TreeMap<>();
    FIXED.forEach((day, name) -> fixed.put(day.atYear(year), name));
    fixed.forEach((date, name) -> add(days, date, name));
    fixed.forEach((date, name) -> {
      if (isWeekend(date) && !MonthDay.from(date).equals(EDUCATION_DAY)) {
        LocalDate moved = date;
        while (isWeekend(moved) || days.containsKey(moved)) {
          moved = moved.plusDays(1);
        }
        add(days, moved, "Почивен ден за " + name);
      }
    });
    return days.entrySet().stream()
        .map(e -> new NonTeachingDay(e.getValue(), e.getKey(), e.getKey()))
        .toList();
  }

  private static void add(Map<LocalDate, String> days, LocalDate date, String name) {
    days.merge(date, name, (old, added) -> old + "; " + added);
  }

  /** Orthodox Easter Sunday in the Gregorian calendar (Meeus' Julian algorithm). */
  public static LocalDate orthodoxEaster(int year) {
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
