package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.DayLoad;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R6: at most 6 academic hours per subgroup per day, penalized per extra hour. */
public final class MaxDailyHours implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.MAX_DAILY_HOURS.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.groupDays(factory)
        .filter((group, day, lessons) -> DayLoad.excessHours(lessons) > 0)
        .penalize(HardSoftScore.ONE_HARD, (group, day, lessons) -> DayLoad.excessHours(lessons))
        .asConstraint(id());
  }
}
