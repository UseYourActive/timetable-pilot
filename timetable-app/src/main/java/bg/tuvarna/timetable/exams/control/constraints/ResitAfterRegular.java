package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamRule;

/**
 * E16: a resit planned together with its regular exam comes on a later day. Penalty: the days it
 * would have to move.
 */
public final class ResitAfterRegular extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.RESIT_AFTER_REGULAR;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.placed(factory)
        .filter(exam -> exam.getKind() == ExamKind.RESIT && exam.getRegularId() != null)
        .join(ExamStreams.placed(factory), Joiners.equal(Exam::getRegularId, Exam::getId))
        .filter((resit, regular) -> daysEarly(resit, regular) > 0)
        .penalize(HardSoftScore.ONE_HARD, ResitAfterRegular::daysEarly)
        .asConstraint(id());
  }

  /** 1 on the same day, 2 a day before, and so on; 0 or less when the resit comes later. */
  static int daysEarly(Exam resit, Exam regular) {
    return (int)
        (regular.assignedSlot().date().toEpochDay()
            - resit.assignedSlot().date().toEpochDay()
            + 1);
  }
}
