package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import java.util.Objects;

/** E9: exams of one sitting share date and start time, in different rooms. */
public final class SittingsTogether extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.SITTINGS_TOGETHER;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.placed(factory)
        .join(
            ExamStreams.placed(factory),
            Joiners.lessThan(Exam::getId),
            Joiners.equal(Exam::getSitting))
        .filter(SittingsTogether::apart)
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }

  static boolean apart(Exam first, Exam second) {
    return !first.assignedSlot().equals(second.assignedSlot())
        || (first.getRoom() != null && Objects.equals(first.getRoom(), second.getRoom()));
  }
}
