package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;

/**
 * E17: the room of an exam has no weekly class at that time. Penalty: overlapping quarter hours per
 * exam and class.
 */
public final class RoomWeeklyClass extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.ROOM_WEEKLY_CLASS;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Exam.class)
        .join(
            WeeklyClass.class,
            Joiners.equal(exam -> exam.assignedRoom().id(), WeeklyClass::roomId),
            Joiners.equal(exam -> exam.assignedSlot().date(), WeeklyClass::date),
            Joiners.filtering((exam, weekly) -> weekly.overlapMinutes(exam) > 0))
        .penalize(HardSoftScore.ONE_HARD, Overlaps::quarters)
        .asConstraint(id());
  }
}
