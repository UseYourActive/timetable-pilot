package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.ConstraintProvider;
import java.util.HashSet;
import java.util.List;
import java.util.ServiceLoader;
import java.util.Set;

/**
 * Collects every {@link PlanningConstraint} on the class path. It holds no rule itself (ADR 0008);
 * levels and weights come from {@link ConstraintWeights} through the solution's weight overrides.
 */
public class TimetableConstraintProvider implements ConstraintProvider {

  private final List<PlanningConstraint> constraints;

  /** The constraints found next to this class (used by Timefold). */
  public TimetableConstraintProvider() {
    this(discover(TimetableConstraintProvider.class.getClassLoader()));
  }

  /**
   * @throws IllegalArgumentException if two constraints share an id
   */
  TimetableConstraintProvider(List<PlanningConstraint> constraints) {
    Set<String> ids = new HashSet<>();
    for (PlanningConstraint constraint : constraints) {
      if (!ids.add(constraint.id())) {
        throw new IllegalArgumentException("Two constraints with id " + constraint.id());
      }
    }
    this.constraints = List.copyOf(constraints);
  }

  /** Every weekly {@link PlanningConstraint} registered as a service in the class loader. */
  static List<PlanningConstraint> discover(ClassLoader loader) {
    return discoverAll(loader).stream().filter(constraint -> !constraint.forExams()).toList();
  }

  /** Every {@link PlanningConstraint} registered as a service, weekly and exam rules alike. */
  public static List<PlanningConstraint> discoverAll(ClassLoader loader) {
    return ServiceLoader.load(PlanningConstraint.class, loader).stream()
        .map(ServiceLoader.Provider::get)
        .toList();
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
