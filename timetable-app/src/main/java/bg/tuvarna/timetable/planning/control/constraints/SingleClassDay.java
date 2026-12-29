package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.DayLoad;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.SingleClassDayMatch;
import java.util.List;

/**
 * R17: a subgroup should not come to the university for one class only (#881). One match per
 * subgroup and day, however many weeks have a single class. Sport counts as a class. Only the
 * weekly full-time timetable counts: a part-time date (R9) often has one block (ADR 0015).
 */
public final class SingleClassDay implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.SINGLE_CLASS_DAY.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.groupDays(factory)
        .filter((group, day, lessons) ->
            day.date() == null && DayLoad.hasSingleClassWeek(lessons, group))
        .penalize(HardSoftScore.ONE_SOFT)
        .justifyWith((group, day, lessons, score) -> new SingleClassDayMatch(group, day))
        .indictWith((group, day, lessons) -> List.of(group, day, lessons))
        .asConstraint(id());
  }
}
