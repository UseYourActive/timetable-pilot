package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R12: the room is one the perfokarta names, when it names any. */
public final class RoomRequest implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.ROOM_REQUEST.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> {
          var allowed = lesson.getSpec().allowedRoomIds();
          return !allowed.isEmpty() && !allowed.contains(lesson.assignedRoom().id());
        })
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
