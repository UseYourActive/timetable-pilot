package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;

/**
 * E19: an exam stays at the date, hour and room it started from, unless moving it pays off
 * elsewhere (F2). Penalty: each exam that left any of them. In a fresh run no exam has a start, so
 * the rule matches nothing.
 */
public final class KeepPlacement extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.KEEP_PLACEMENT;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Exam.class)
        .filter(Exam::movedFromStart)
        .penalize(HardSoftScore.ONE_SOFT)
        .asConstraint(id());
  }
}
