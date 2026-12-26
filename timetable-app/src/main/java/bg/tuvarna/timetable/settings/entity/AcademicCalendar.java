package bg.tuvarna.timetable.settings.entity;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

/**
 * The non-teaching days of the academic calendar (F6), sorted by first day and never overlapping.
 * Part-time planning, exams and calendar files all read this one list.
 */
public record AcademicCalendar(List<NonTeachingDay> days) {

  public AcademicCalendar {
    days = days.stream().sorted(Comparator.comparing(NonTeachingDay::first)).toList();
    for (int i = 1; i < days.size(); i++) {
      NonTeachingDay before = days.get(i - 1);
      NonTeachingDay after = days.get(i);
      if (before.overlaps(after)) {
        throw new IllegalArgumentException(
            "„" + before.name() + "“ и „" + after.name() + "“ се застъпват: " + after.first());
      }
    }
  }

  /** Every non-teaching date, sorted. */
  public Set<LocalDate> dates() {
    Set<LocalDate> dates = new TreeSet<>();
    days.forEach(day -> dates.addAll(day.dates()));
    return dates;
  }

  /** The non-teaching dates from {@code from} to {@code to}, both inclusive, sorted. */
  public Set<LocalDate> datesBetween(LocalDate from, LocalDate to) {
    Set<LocalDate> dates = new TreeSet<>();
    for (LocalDate date : dates()) {
      if (!date.isBefore(from) && !date.isAfter(to)) {
        dates.add(date);
      }
    }
    return dates;
  }
}
