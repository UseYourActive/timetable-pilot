package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.TimeGrid;

/**
 * R9: a part-time class fills one block of the official part-time sheets: 3 hours at 8:15–11:00 or
 * 14:15–17:00, 2 hours at 11:15–12:45 or 17:15–19:00; the 13:15–14:00 break stays free.
 */
public final class PartTimeBlock implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.PART_TIME_BLOCK.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.datedLessons(factory)
        .filter(lesson -> !TimeGrid.isPartTimeBlock(lesson.getStartHour(), lesson.getHours()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
