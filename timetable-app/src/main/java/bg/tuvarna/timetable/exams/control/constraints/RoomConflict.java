package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;

/** E5: a room holds one exam at a time. Penalty: overlapping quarter hours. */
public final class RoomConflict extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.ROOM_CONFLICT;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEachUniquePair(
            Exam.class,
            Joiners.equal(Exam::getRoom),
            Joiners.equal(exam -> exam.assignedSlot().date()),
            Joiners.filtering(
                (first, second) ->
                    !first.getSitting().equals(second.getSitting())
                        && first.overlapMinutes(second) > 0))
        .penalize(HardSoftScore.ONE_HARD, Overlaps::quarters)
        .asConstraint(id());
  }
}
