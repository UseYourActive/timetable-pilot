package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.util.List;
import java.util.function.IntUnaryOperator;
import org.jspecify.annotations.Nullable;

/** Measures one day of one subgroup or teacher: gaps, hours, and the lecture mix. */
public final class DayLoad {

  /** Most academic hours a subgroup may have in one day (R6) unless its programme is listed. */
  public static final int MAX_HOURS_PER_DAY = DailyHoursLimits.DEFAULT_HOURS;

  private DayLoad() {}

  /**
   * Idle academic hours between the day's classes in the week that has the most of them (R13), the
   * same view as {@link #peakWeeklyHours}. Lunch is not a gap (hours are numbered straight across
   * it), and classes that share no week make no gap. Part-time classes of one date all meet.
   *
   * <p>The solver calls this for every changed day, so weeks with the same set of classes are
   * looked at once and the hours of a week are the bits of one number.
   */
  public static int gapHours(List<Lesson> lessons) {
    return worstGapHours(lessons, null);
  }

  /**
   * {@link #gapHours(List)} of one subgroup: a joined class that goes on after the end of the
   * subgroup's own term (R2, R3) is no class of its day in those weeks.
   */
  public static int gapHours(List<Lesson> lessons, StudentGroup group) {
    return worstGapHours(lessons, group);
  }

  /**
   * The different academic hours with at least one class in the week that has the most of them
   * (R20). Unlike {@link #peakWeeklyHours}, classes at the same time count once. Part-time classes
   * of one date all meet. Written like {@link #gapHours(List)}, because the solver calls it as
   * often.
   */
  public static int occupiedHours(List<Lesson> lessons) {
    return worstWeek(lessons, null, Integer::bitCount);
  }

  private static int worstGapHours(List<Lesson> lessons, @Nullable StudentGroup group) {
    return worstWeek(lessons, group, DayLoad::idleBits);
  }

  /** The highest measure of any week; the measure gets the busy hours of a week as bits. */
  private static int worstWeek(
      List<Lesson> lessons, @Nullable StudentGroup group, IntUnaryOperator measure) {
    int weeksLeft = 0;
    for (Lesson lesson : lessons) {
      weeksLeft |= weekBits(lesson, group);
    }
    int worst = 0;
    while (weeksLeft != 0) {
      int week = Integer.lowestOneBit(weeksLeft);
      int sameClasses = weeksLeft;
      int busy = 0;
      for (Lesson lesson : lessons) {
        int weeks = weekBits(lesson, group);
        if ((weeks & week) != 0) {
          sameClasses &= weeks;
          busy |= ((1 << lesson.getHours()) - 1) << lesson.getStartHour();
        } else {
          sameClasses &= ~weeks;
        }
      }
      worst = Math.max(worst, measure.applyAsInt(busy));
      weeksLeft &= ~sameClasses;
    }
    return worst;
  }

  /** The weeks of a class as bits; a date is one day, so its classes share one week. */
  private static int weekBits(Lesson lesson, @Nullable StudentGroup group) {
    if (lesson.isDated()) {
      return 1;
    }
    return (group == null ? lesson.getWeeks() : lesson.getSpec().weeksOf(group)).mask();
  }

  /** The zeros between the first and the last one of a number that is not 0. */
  private static int idleBits(int busy) {
    int span =
        Integer.SIZE - Integer.numberOfLeadingZeros(busy) - Integer.numberOfTrailingZeros(busy);
    return span - Integer.bitCount(busy);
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

  /**
   * True when the subgroup has exactly one class in some week of the day (R17). A joined class
   * counts only until the end of the subgroup's own term, as in {@link #gapHours(List,
   * StudentGroup)}.
   */
  public static boolean hasSingleClassWeek(List<Lesson> lessons, StudentGroup group) {
    int once = 0;
    int more = 0;
    for (Lesson lesson : lessons) {
      int weeks = weekBits(lesson, group);
      more |= once & weeks;
      once |= weeks;
    }
    return (once & ~more) != 0;
  }

  private static int lastWeek(List<Lesson> lessons) {
    int last = 0;
    for (Lesson lesson : lessons) {
      last = Math.max(last, lesson.getWeeks().lastWeek());
    }
    return last;
  }
}
