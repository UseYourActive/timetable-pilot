package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Rule;
import java.util.Objects;

/** R9: a part-time class is held between the start and the end date staff chose. */
public final class PartTimeInPeriod implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.PART_TIME_PERIOD.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.datedLessons(factory)
        .join(PartTimePeriod.class)
        .filter((lesson, period) -> !period.contains(Objects.requireNonNull(lesson.slot().date())))
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
