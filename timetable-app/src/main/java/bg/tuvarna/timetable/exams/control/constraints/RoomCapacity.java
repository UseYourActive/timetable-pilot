package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;

/** E6: the room seats the exam's students. Penalty: missing seats. */
public final class RoomCapacity extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.ROOM_CAPACITY;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Exam.class)
        .filter(exam -> missingSeats(exam) > 0)
        .penalize(HardSoftScore.ONE_HARD, RoomCapacity::missingSeats)
        .asConstraint(id());
  }

  static int missingSeats(Exam exam) {
    return exam.getStudents() - exam.assignedRoom().capacity();
  }
}
