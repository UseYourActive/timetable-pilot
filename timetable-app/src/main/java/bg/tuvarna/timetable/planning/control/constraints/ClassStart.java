package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.TimeGrid;

/** R1: 2-hour classes start at a period start; 3-hour ones also at 8:15 or 14:15. */
public final class ClassStart implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.CLASS_START.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.placed(factory)
        .filter(lesson -> !TimeGrid.startHours(lesson.getHours()).contains(lesson.getStartHour()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
