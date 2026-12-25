package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R12: the room seats every student of the class. */
public final class RoomCapacity implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.ROOM_CAPACITY.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEach(Lesson.class)
        .filter(lesson -> lesson.assignedRoom().capacity() < lesson.getSpec().studentCount())
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
