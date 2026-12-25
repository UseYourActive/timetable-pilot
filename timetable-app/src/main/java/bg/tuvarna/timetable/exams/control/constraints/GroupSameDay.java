package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.exams.entity.ExamRule;

/** E2: a group has at most one exam a day. */
public final class GroupSameDay extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.GROUP_SAME_DAY;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.groupPairs(factory)
        .filter((first, second) -> first.assignedSlot().date().equals(second.assignedSlot().date()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
