package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.TimeGrid;

/** R5: nothing between 12:45 and 13:30. */
public final class LunchBreak implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.LUNCH_BREAK.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.placed(factory)
        .filter(lesson -> TimeGrid.crossesLunch(lesson.getStartHour(), lesson.getHours()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
