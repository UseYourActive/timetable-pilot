package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.DayLoad;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R13: few idle hours between a subgroup's classes, per academic hour of its worst week. */
public final class StudentGaps implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.STUDENT_GAPS.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.groupDays(factory)
        .filter((group, day, lessons) -> DayLoad.gapHours(lessons, group) > 0)
        .penalize(HardSoftScore.ONE_SOFT, (group, day, lessons) -> DayLoad.gapHours(lessons, group))
        .asConstraint(id());
  }
}
