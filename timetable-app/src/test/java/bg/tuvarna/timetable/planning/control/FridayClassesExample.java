package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.entity.Lesson;
import java.time.DayOfWeek;

/**
 * A constraint that exists only in the tests: it shows that a new rule is one new class and one
 * line in a services file (see {@code src/test/resources/extension}), and no existing class.
 */
public final class FridayClassesExample implements PlanningConstraint {

  static final String ID = "friday-classes-example";

  @Override
  public String id() {
    return ID;
  }

  @Override
  public Constraint define(ConstraintFactory factory) {
    return factory
        .forEachIncludingUnassigned(Lesson.class)
        .filter(lesson -> lesson.getTimeslot() != null && lesson.getDay() == DayOfWeek.FRIDAY)
        .penalize(HardSoftScore.ONE_SOFT)
        .asConstraint(id());
  }
}
