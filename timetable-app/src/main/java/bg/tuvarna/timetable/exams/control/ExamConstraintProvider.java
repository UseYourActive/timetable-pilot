package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.ConstraintProvider;
import bg.tuvarna.timetable.planning.control.PlanningConstraint;
import bg.tuvarna.timetable.planning.control.TimetableConstraintProvider;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Collects every exam {@link PlanningConstraint} on the class path (ADR 0008, ADR 0012). Levels and
 * weights come from {@link ExamConstraintWeights} through the solution's weight overrides.
 */
public class ExamConstraintProvider implements ConstraintProvider {

  private final List<PlanningConstraint> constraints;

  /** The exam constraints found next to this class (used by Timefold). */
  public ExamConstraintProvider() {
    this(
        TimetableConstraintProvider.discoverAll(ExamConstraintProvider.class.getClassLoader())
            .stream()
            .filter(PlanningConstraint::forExams)
            .toList());
  }

  /**
   * @throws IllegalArgumentException if two constraints share an id
   */
  ExamConstraintProvider(List<PlanningConstraint> constraints) {
    Set<String> ids = new HashSet<>();
    for (PlanningConstraint constraint : constraints) {
      if (!ids.add(constraint.id())) {
        throw new IllegalArgumentException("Two constraints with id " + constraint.id());
      }
    }
    this.constraints = List.copyOf(constraints);
  }

  /** The collected constraints, in discovery order. */
  public List<PlanningConstraint> constraints() {
    return constraints;
  }

  @Override
  public Constraint[] defineConstraints(ConstraintFactory factory) {
    return constraints.stream()
        .map(constraint -> define(constraint, factory))
        .toArray(Constraint[]::new);
  }

  private static Constraint define(PlanningConstraint constraint, ConstraintFactory factory) {
    Constraint built = constraint.define(factory);
    String name = built.getConstraintRef().constraintName();
    if (!name.equals(constraint.id())) {
      throw new IllegalStateException(
          "Constraint " + constraint.id() + " is named " + name + "; its name must be its id");
    }
    return built;
  }
}
