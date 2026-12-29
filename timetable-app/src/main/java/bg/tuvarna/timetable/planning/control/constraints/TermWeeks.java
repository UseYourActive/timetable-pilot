package bg.tuvarna.timetable.planning.control.constraints;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.entity.Rule;

/**
 * R3: classes run only in the weeks of their term (maritime and final year: weeks 1–10). A joined
 * class may run until the longest term of its groups ends.
 */
public final class TermWeeks implements PlanningConstraint {

  @Override
  public String id() {
    return Rule.TERM_WEEKS.id();
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return SharedStreams.timedLessons(factory)
        .filter(lesson -> lesson.getWeeks().lastWeek() > lesson.getSpec().lastTermWeek())
        .penalize(HardSoftScore.ONE_HARD)
        .asConstraint(id());
  }
}
