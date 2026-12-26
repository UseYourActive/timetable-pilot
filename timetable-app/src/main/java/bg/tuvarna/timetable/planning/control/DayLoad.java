package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import java.util.Comparator;
import java.util.List;

/** Measures one day of one subgroup or teacher: gaps, hours, and the lecture mix. */
public final class DayLoad {

  /** Most academic hours a subgroup may have in one day (R6) unless its programme is listed. */
  public static final int MAX_HOURS_PER_DAY = DailyHoursLimits.DEFAULT_HOURS;

  private DayLoad() {}

  /**
   * Idle academic hours between the day's classes. Lunch is not a gap (hours are numbered straight
   * across it) and parallel classes (odd/even weeks) never count as a gap.
   */
  public static int gapHours(List<Lesson> lessons) {
    List<Lesson> sorted =
        lessons.stream().sorted(Comparator.comparingInt(Lesson::getStartHour)).toList();
    if (sorted.isEmpty()) {
      return 0;
    }
    int gaps = 0;
    int busyUntil = sorted.getFirst().getEndHour();
    for (Lesson lesson : sorted.subList(1, sorted.size())) {
      if (lesson.getStartHour() > busyUntil) {
        gaps += lesson.getStartHour() - busyUntil;
      }
      busyUntil = Math.max(busyUntil, lesson.getEndHour());
    }
    return gaps;
  }

  /** The most academic hours the day holds in any single week. */
  public static int peakWeeklyHours(List<Lesson> lessons) {
    int peak = 0;
    int last = lastWeek(lessons);
    for (int week = 1; week <= last; week++) {
      int hours = 0;
      for (Lesson lesson : lessons) {
        if (lesson.getWeeks().contains(week)) {
          hours += lesson.getHours();
        }
      }
      peak = Math.max(peak, hours);
    }
    return peak;
  }

  /** Hours above the default daily maximum in the busiest week; 0 when within it (R6). */
  public static int excessHours(List<Lesson> lessons) {
    return excessHours(lessons, MAX_HOURS_PER_DAY);
  }

  /** Hours above {@code limit} in the busiest week; 0 when within the limit (R6). */
  public static int excessHours(List<Lesson> lessons, int limit) {
    return Math.max(0, peakWeeklyHours(lessons) - limit);
  }

  /** True when, in some week, the day has lectures but no other kind of class (R7). */
  public static boolean hasLecturesOnlyWeek(List<Lesson> lessons) {
    int last = lastWeek(lessons);
    for (int week = 1; week <= last; week++) {
      boolean lecture = false;
      boolean other = false;
      for (Lesson lesson : lessons) {
        if (lesson.getWeeks().contains(week)) {
          if (lesson.getType() == LessonType.LECTURE) {
            lecture = true;
          } else {
            other = true;
          }
        }
      }
      if (lecture && !other) {
        return true;
      }
    }
    return false;
  }

  private static int lastWeek(List<Lesson> lessons) {
    int last = 0;
    for (Lesson lesson : lessons) {
      last = Math.max(last, lesson.getWeeks().lastWeek());
    }
    return last;
  }
}
