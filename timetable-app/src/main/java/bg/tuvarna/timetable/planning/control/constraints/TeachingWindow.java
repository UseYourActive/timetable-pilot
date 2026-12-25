package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.TimeGrid;

/** R1: a class ends by 20:00. */
public final class TeachingWindow implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.TEACHING_WINDOW.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.placed(factory)
        .filter(lesson -> TimeGrid.endsAfterDay(lesson.getStartHour(), lesson.getHours()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
