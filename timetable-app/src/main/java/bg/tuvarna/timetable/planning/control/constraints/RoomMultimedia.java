package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R12: the room has a projector, and a computer when the teacher brings none. */
public final class RoomMultimedia implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.ROOM_MULTIMEDIA.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> {
          Room room = lesson.assignedRoom();
          return (lesson.getSpec().needsProjector() && !room.hasProjector())
              || (lesson.getSpec().needsPc() && !room.hasPc());
        })
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
