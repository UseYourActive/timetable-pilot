package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;

/**
 * The fixed weekly grid (spec "Time grid"; source of truth: docs/reference/example-timetable.png).
 *
 * <p>A teaching day has 13 academic hours of 45 minutes, grouped in periods of two hours. Period 3
 * runs 11:15–12:45 without an inner break, lunch is 12:45–13:30, and period 7 is a single hour.
 * Classes start at a period start; a 3-hour class runs into the next period's first hour.
 */
public final class TimeGrid {

  /** Number of academic hours in a teaching day. */
  public static final int HOURS_PER_DAY = 13;

  /** The last academic hour before the lunch break (R5). */
  public static final int LAST_HOUR_BEFORE_LUNCH = 6;

  /** The teaching days of the repeating week (R1). */
  public static final List<DayOfWeek> DAYS =
      List.of(
          DayOfWeek.MONDAY,
          DayOfWeek.TUESDAY,
          DayOfWeek.WEDNESDAY,
          DayOfWeek.THURSDAY,
          DayOfWeek.FRIDAY);

  private static final List<AcademicHour> HOURS =
      List.of(
          hour(1, 7, 15, 8, 0, 1),
          hour(2, 8, 15, 9, 0, 1),
          hour(3, 9, 15, 10, 0, 2),
          hour(4, 10, 15, 11, 0, 2),
          hour(5, 11, 15, 12, 0, 3),
          hour(6, 12, 0, 12, 45, 3),
          hour(7, 13, 30, 14, 15, 4),
          hour(8, 14, 15, 15, 0, 4),
          hour(9, 15, 15, 16, 0, 5),
          hour(10, 16, 15, 17, 0, 5),
          hour(11, 17, 15, 18, 0, 6),
          hour(12, 18, 15, 19, 0, 6),
          hour(13, 19, 15, 20, 0, 7));

  /**
   * The column labels of a part-time sheet
   * (docs/reference/example-part-time-im-course-1-week-1.png): the weekly hours, except hour 6
   * (12:15–13:00) and the break hour 7 (13:15–14:00).
   */
  private static final List<AcademicHour> PART_TIME_HOURS =
      HOURS.stream()
          .map(h ->
              switch (h.index()) {
                case 6 -> hour(6, 12, 15, 13, 0, 3);
                case 7 -> hour(7, 13, 15, 14, 0, 4);
                default -> h;
              })
          .toList();

  /** Hours at which a 2-hour class may start: the first hour of every two-hour period. */
  public static final List<Integer> CLASS_START_HOURS = List.of(1, 3, 5, 7, 9, 11);

  /**
   * Hours at which a 3-hour class may start: period starts that do not run into lunch, plus 8:15
   * and 14:15, which the official timetables use for 3-hour classes (8:15–11:00, 14:15–17:00).
   */
  public static final List<Integer> LONG_CLASS_START_HOURS = List.of(1, 2, 3, 7, 8, 9, 11);

  /**
   * Part-time blocks of 3 hours (R9, official part-time sheets): 8:15–11:00 and 14:15–17:00. The
   * hour 13:30–14:15 (the 13:15–14:00 column of the sheet) is the break and never used.
   */
  public static final List<Integer> PART_TIME_LONG_START_HOURS = List.of(2, 8);

  /** Part-time blocks of 2 hours: 11:15–13:00 and 17:15–19:00 on the part-time sheets. */
  public static final List<Integer> PART_TIME_SHORT_START_HOURS = List.of(5, 11);

  /** The hour of the part-time break (13:15–14:00 on the sheets). */
  public static final int PART_TIME_BREAK_HOUR = 7;

  private static final Map<DayOfWeek, String> DAY_LABELS =
      Map.of(
          DayOfWeek.MONDAY, "понеделник",
          DayOfWeek.TUESDAY, "вторник",
          DayOfWeek.WEDNESDAY, "сряда",
          DayOfWeek.THURSDAY, "четвъртък",
          DayOfWeek.FRIDAY, "петък",
          DayOfWeek.SATURDAY, "събота",
          DayOfWeek.SUNDAY, "неделя");

  private TimeGrid() {}

  public static List<AcademicHour> hours() {
    return HOURS;
  }

  /** The academic hours as the official part-time sheets label them (R9). */
  public static List<AcademicHour> partTimeHours() {
    return PART_TIME_HOURS;
  }

  /** The academic hour with the given 1-based index. */
  public static AcademicHour hour(int index) {
    if (index < 1 || index > HOURS_PER_DAY) {
      throw new IllegalArgumentException("No academic hour " + index);
    }
    return HOURS.get(index - 1);
  }

  /** The start hours allowed for a class of the given length (R1). */
  public static List<Integer> startHours(int length) {
    return length >= 3 ? LONG_CLASS_START_HOURS : CLASS_START_HOURS;
  }

  /** The start hours of a part-time class of the given length (R9); empty for other lengths. */
  public static List<Integer> partTimeStartHours(int length) {
    return switch (length) {
      case 3 -> PART_TIME_LONG_START_HOURS;
      case 2 -> PART_TIME_SHORT_START_HOURS;
      default -> List.of();
    };
  }

  /** True when a part-time class of {@code length} hours may start at {@code startHour}. */
  public static boolean isPartTimeBlock(int startHour, int length) {
    return partTimeStartHours(length).contains(startHour);
  }

  /** Timeslots a class of the given length may start in. */
  public static List<Timeslot> timeslots(int length) {
    return DAYS.stream()
        .flatMap(day -> startHours(length).stream().map(start -> new Timeslot(day, start)))
        .toList();
  }

  /** Every timeslot any class may start in. */
  public static List<Timeslot> timeslots() {
    return DAYS.stream()
        .flatMap(day ->
            java.util.stream.Stream.concat(
                    CLASS_START_HOURS.stream(), LONG_CLASS_START_HOURS.stream())
                .distinct()
                .sorted()
                .map(start -> new Timeslot(day, start)))
        .toList();
  }

  /** True when a class of {@code length} hours starting at {@code startHour} ends after 20:00. */
  public static boolean endsAfterDay(int startHour, int length) {
    return startHour + length - 1 > HOURS_PER_DAY;
  }

  /** True when a class of {@code length} hours starting at {@code startHour} runs into lunch. */
  public static boolean crossesLunch(int startHour, int length) {
    int lastHour = startHour + length - 1;
    return startHour <= LAST_HOUR_BEFORE_LUNCH && lastHour > LAST_HOUR_BEFORE_LUNCH;
  }

  public static String dayLabel(DayOfWeek day) {
    return DAY_LABELS.getOrDefault(day, day.name());
  }

  private static AcademicHour hour(
      int index, int startH, int startM, int endH, int endM, int period) {
    return new AcademicHour(index, LocalTime.of(startH, startM), LocalTime.of(endH, endM), period);
  }
}
