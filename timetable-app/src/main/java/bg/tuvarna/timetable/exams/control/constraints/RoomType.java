package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;

/** E7: the room has the required type and is one of the exam's rooms when it lists any. */
public final class RoomType extends ExamConstraint {

  @Override
  ExamRule examRule() {
    return ExamRule.ROOM_TYPE;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Exam.class)
        .filter(RoomType::wrongRoom)
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }

  static boolean wrongRoom(Exam exam) {
    var room = exam.assignedRoom();
    return (exam.getRoomType() != null && room.type() != exam.getRoomType())
        || (!exam.getAllowedRooms().isEmpty() && !exam.getAllowedRooms().contains(room.id()));
  }
}
