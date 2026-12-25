package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSession;

/** E13: spread a group's exams; each day a pair is closer than the minimum gap + 2 costs. */
public final class Spread extends ExamConstraint {

  /** Days above the minimum gap that are still worth having. */
  static final int EXTRA_DAYS = 2;

  @Override
  ExamRule examRule() {
    return ExamRule.SPREAD;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.groupPairsInSession(factory)
        .filter((first, second, session) -> daysShort(first, second, session) > 0)
        .penalize(HardSoftScore.ONE_SOFT, Spread::daysShort)
        .asConstraint(id());
  }

  static int daysShort(Exam first, Exam second, ExamSession session) {
    return session.minDaysBetween(first, second)
        + EXTRA_DAYS
        - first.assignedSlot().daysTo(second.assignedSlot());
  }
}
