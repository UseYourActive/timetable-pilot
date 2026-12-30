package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.ShortNightMatch;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.util.List;

/**
 * R18: a subgroup whose classes end at 19:00 or later should not start at 7:15 the next day (#882).
 * One match per subgroup and evening, however many classes and weeks. Both classes must take place
 * in the same week of the subgroup's own term. Only the weekly full-time timetable counts, from
 * Monday to Friday; a part-time date (R9) does not (ADR 0015).
 *
 * <p>The rule starts from the few classes at the two ends of the day and not from whole days, so a
 * move of any other class costs it almost nothing.
 */
public final class ShortNight implements PlanningConstraint {

  /** The exclusive end hour of a class that ends at 19:00, the end of academic hour 12. */
  private static final int LATE_END = 13;

  /** The academic hour that starts at 7:15. */
  private static final int FIRST_HOUR = 1;

  /**
   * One end of a night of a subgroup.
   *
   * @param group the subgroup
   * @param evening the day before the night, also for the class of the morning after it
   * @param weeks the weeks in which the subgroup has the class
   */
  private record NightEnd(StudentGroup group, DayOfWeek evening, WeekSet weeks) {}

  @Override
  public String id() {
    return Rule.SHORT_NIGHT.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.timedLessons(factory)
        .filter(ShortNight::endsLate)
        .flattenLast(lesson -> nightEnds(lesson, lesson.getDay()))
        .join(
            SharedStreams.timedLessons(factory)
                .filter(ShortNight::startsEarly)
                .flattenLast(lesson -> nightEnds(lesson, lesson.getDay().minus(1))),
            Joiners.equal(NightEnd::group),
            Joiners.equal(NightEnd::evening),
            Joiners.filtering((late, early) -> late.weeks().overlaps(early.weeks())))
        .groupBy((late, early) -> late.group(), (late, early) -> late.evening())
        .penalize(HardSoftScore.ONE_SOFT)
        .justifyWith((group, evening, score) -> new ShortNightMatch(group, evening))
        .asConstraint(id());
  }

  /** Friday has no next day in the week. */
  private static boolean endsLate(Lesson lesson) {
    return lesson.getEndHour() >= LATE_END
        && !lesson.isDated()
        && lesson.getDay() != DayOfWeek.FRIDAY;
  }

  /** Monday has no day before it in the week. */
  private static boolean startsEarly(Lesson lesson) {
    return lesson.getStartHour() == FIRST_HOUR
        && !lesson.isDated()
        && lesson.getDay() != DayOfWeek.MONDAY;
  }

  private static List<NightEnd> nightEnds(Lesson lesson, DayOfWeek evening) {
    return lesson.getGroups().stream()
        .map(group -> new NightEnd(group, evening, lesson.getSpec().weeksOf(group)))
        .toList();
  }
}
