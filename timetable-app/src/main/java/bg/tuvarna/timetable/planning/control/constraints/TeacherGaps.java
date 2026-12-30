package bg.tuvarna.timetable.planning.control.constraints;

import static ai.timefold.solver.core.api.score.stream.ConstraintCollectors.toList;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.DayLoad;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R13: few idle hours between a teacher's classes, per academic hour of the worst week. */
public final class TeacherGaps implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.TEACHER_GAPS.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.timedLessons(factory)
        .groupBy(Lesson::getTeacher, Lesson::getCalendarDay, toList())
        .filter((teacher, day, lessons) -> DayLoad.gapHours(lessons) > 0)
        .penalize(HardSoftScore.ONE_SOFT, (teacher, day, lessons) -> DayLoad.gapHours(lessons))
        .asConstraint(id());
  }
}
