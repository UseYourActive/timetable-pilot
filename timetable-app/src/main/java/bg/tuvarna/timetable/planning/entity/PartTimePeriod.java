package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/**
 * The period staff chose for part-time study (R9): classes are held on dates from {@code start} to
 * {@code end}, Monday to Saturday, except on holidays. The official part-time sheets of 31.08 to
 * 19.09.2026 run Monday to Saturday and leave 07.09.2026 (the moved holiday of 6 September) free.
 *
 * @param start first date classes may be held on
 * @param end last date classes may be held on, inclusive
 * @param holidays dates without classes
 * @param termStart the first teaching day of the full-time term (week 1 is the Monday-to-Sunday
 *     week that holds it), or null when unknown: then a part-time class meets the weekly classes of
 *     its weekday on every date
 */
public record PartTimePeriod(
    LocalDate start, LocalDate end, Set<LocalDate> holidays, @Nullable LocalDate termStart) {

  /** A period without a known term start. */
  public PartTimePeriod(LocalDate start, LocalDate end, Set<LocalDate> holidays) {
    this(start, end, holidays, null);
  }

  /** The same period, related to the full-time term that starts on {@code first}. */
  public PartTimePeriod withTermStart(LocalDate first) {
    return new PartTimePeriod(start, end, holidays, first);
  }

  public PartTimePeriod {
    if (end.isBefore(start)) {
      throw new IllegalArgumentException("The period ends before it starts: " + start + " " + end);
    }
    holidays = Set.copyOf(holidays);
  }

  /** True when the date is inside the period, holidays included. */
  public boolean contains(LocalDate date) {
    return !date.isBefore(start) && !date.isAfter(end);
  }

  public boolean isHoliday(LocalDate date) {
    return holidays.contains(date);
  }

  /** The dates classes may be held on: Monday to Saturday in the period, holidays left out. */
  public List<LocalDate> teachingDates() {
    return start
        .datesUntil(end.plusDays(1))
        .filter(date -> date.getDayOfWeek() != DayOfWeek.SUNDAY && !isHoliday(date))
        .toList();
  }

  /**
   * The weeks of the period, one list per week from Monday to Saturday, holidays included: the
   * official part-time sheets show one week each.
   */
  public List<List<LocalDate>> weeks() {
    List<List<LocalDate>> weeks = new ArrayList<>();
    List<LocalDate> week = new ArrayList<>();
    for (LocalDate date : start.datesUntil(end.plusDays(1)).toList()) {
      if (date.getDayOfWeek() == DayOfWeek.MONDAY && !week.isEmpty()) {
        weeks.add(List.copyOf(week));
        week.clear();
      }
      if (date.getDayOfWeek() != DayOfWeek.SUNDAY) {
        week.add(date);
      }
    }
    if (!week.isEmpty()) {
      weeks.add(List.copyOf(week));
    }
    return weeks;
  }

  /** Every timeslot a part-time class of the given length may start in (R9). */
  public List<Timeslot> timeslots(int length) {
    return teachingDates().stream()
        .flatMap(date ->
            TimeGrid.partTimeStartHours(length).stream().map(hour -> Timeslot.on(date, hour)))
        .toList();
  }
}
