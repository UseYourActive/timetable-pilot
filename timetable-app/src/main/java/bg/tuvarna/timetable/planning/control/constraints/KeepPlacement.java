package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;

/**
 * R15: a re-solve keeps a class at the time and room it had in the timetable the run started from,
 * unless moving it pays off elsewhere (F2). A fresh run has no start placement, so the rule matches
 * nothing there; it is active only in re-solves.
 */
public final class KeepPlacement implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.KEEP_PLACEMENT.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(Lesson::movedFromStart)
        .penalize(HardSoftScore.ONE_SOFT)
        .asConstraint(id());
  }
}
