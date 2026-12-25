package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;

/**
 * E4: an examiner is never in two overlapping exams. Rooms of one sitting are one exam. Penalty:
 * overlapping quarter hours.
 */
public final class TeacherConflict extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.TEACHER_CONFLICT;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return ExamStreams.placed(factory)
        .join(
            ExamStreams.placed(factory),
            Joiners.lessThan(Exam::getId),
            Joiners.equal(exam -> exam.assignedSlot().date()),
            Joiners.filtering(
                (first, second) ->
                    !first.getSitting().equals(second.getSitting())
                        && first.sharesExaminerWith(second)
                        && first.overlapMinutes(second) > 0))
        .penalize(HardSoftScore.ONE_HARD, Overlaps::quarters)
        .asConstraint(id());
  }
}
