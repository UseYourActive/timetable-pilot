package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;

/** R10: a subgroup attends one class at a time. */
public final class StudentGroupConflict implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.STUDENT_GROUP_CONFLICT.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.placed(factory)
        .join(
            SharedStreams.placed(factory),
            Joiners.lessThan(Lesson::getId),
            Joiners.equal(Lesson::getDay),
            Joiners.overlapping(Lesson::getStartHour, Lesson::getEndHour))
        .filter((first, second) ->
            first.sharesGroupWith(second) && first.getWeeks().overlaps(second.getWeeks()))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
