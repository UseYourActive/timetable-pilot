package bg.tuvarna.timetable.planning.control.constraints;

import static ai.timefold.solver.core.api.score.stream.ConstraintCollectors.toList;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.DayLoad;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.TeacherDailyHoursMatch;
import bg.tuvarna.timetable.planning.entity.TeacherHoursLimit;
import java.util.List;

/**
 * R20: at most 8 academic hours of weekly classes per teacher and day (#996), penalized per extra
 * hour of the busiest week. Classes at the same time count once, because R10 already punishes the
 * overlap. A part-time date (R9) does not count (ADR 0015). The limit is a problem fact.
 */
public final class TeacherDailyHours implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.TEACHER_DAILY_HOURS.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.timedLessons(factory)
        .filter(lesson -> !lesson.isDated())
        .groupBy(Lesson::getTeacher, Lesson::getCalendarDay, toList())
        .join(TeacherHoursLimit.class)
        .filter((teacher, day, lessons, limit) -> excessHours(lessons, limit) > 0)
        .penalize(
            HardSoftScore.ONE_SOFT, (teacher, day, lessons, limit) -> excessHours(lessons, limit))
        .justifyWith((teacher, day, lessons, limit, score) ->
            new TeacherDailyHoursMatch(teacher, day, DayLoad.occupiedHours(lessons), limit.hours()))
        .indictWith((teacher, day, lessons, limit) -> List.of(teacher, day, lessons))
        .asConstraint(id());
  }

  private static int excessHours(List<Lesson> lessons, TeacherHoursLimit limit) {
    return DayLoad.occupiedHours(lessons) - limit.hours();
  }
}
