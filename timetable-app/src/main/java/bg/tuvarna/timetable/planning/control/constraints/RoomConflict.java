package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R10: a room hosts one class at a time (odd/even weeks may share). */
public final class RoomConflict implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.ROOM_CONFLICT.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEachUniquePair(
            Lesson.class,
            Joiners.equal(Lesson::getDay),
            Joiners.equal(Lesson::assignedRoom),
            Joiners.overlapping(Lesson::getStartHour, Lesson::getEndHour))
        .filter((first, second) ->
            !first.assignedRoom().isShared() && first.getWeeks().overlaps(second.getWeeks()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
