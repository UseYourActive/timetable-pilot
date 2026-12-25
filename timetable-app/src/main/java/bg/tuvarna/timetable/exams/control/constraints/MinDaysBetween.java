package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSession;

/**
 * E3 (F8): two exams of a group are at least the session's minimum gap apart; the gap differs for
 * full-time and part-time study and for resits. Penalty: the missing days.
 */
public final class MinDaysBetween extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.MIN_DAYS_BETWEEN;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.groupPairsInSession(factory)
        .filter((first, second, session) -> missingDays(first, second, session) > 0)
        .penalize(HardSoftScore.ONE_HARD, MinDaysBetween::missingDays)
        .asConstraint(id());
  }

  static int missingDays(Exam first, Exam second, ExamSession session) {
    return session.minDaysBetween(first, second)
        - first.assignedSlot().daysTo(second.assignedSlot());
  }
}
