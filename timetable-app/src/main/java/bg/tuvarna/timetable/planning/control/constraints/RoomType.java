package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R12: the room has the type the class needs (when the perfokarta names no room). */
public final class RoomType implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.ROOM_TYPE.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> {
          var required = lesson.getSpec().requiredRoomType();
          return required != null && lesson.assignedRoom().type() != required;
        })
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
