package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.DayLoad;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.DailyHoursMatch;
import bg.tuvarna.timetable.planning.entity.Rule;
import java.util.List;

/**
 * R6: at most 6 academic hours per subgroup per day, or the own limit of a listed programme (#21),
 * penalized per extra hour. The limits are a problem fact; the match names the limit that applied.
 */
public final class MaxDailyHours implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.MAX_DAILY_HOURS.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.groupDays(factory)
        .join(DailyHoursLimits.class)
        .filter((group, day, lessons, limits) ->
            DayLoad.excessHours(lessons, limits.hoursFor(group)) > 0)
        .penalize(
            HardSoftScore.ONE_HARD,
            (group, day, lessons, limits) -> DayLoad.excessHours(lessons, limits.hoursFor(group)))
        .justifyWith((group, day, lessons, limits, score) ->
            new DailyHoursMatch(
                group,
                day,
                DayLoad.peakWeeklyHours(lessons),
                limits.hoursFor(group),
                limits.isListed(group)))
        .indictWith((group, day, lessons, limits) -> List.of(group, day, lessons))
        .asConstraint(id());
  }
}
