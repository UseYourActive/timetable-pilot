package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.entity.Rule;
import java.util.Optional;

/**
 * One planning rule as a Timefold constraint (Strategy, ADR 0008). Implementations are found with
 * {@link java.util.ServiceLoader}: a new rule is a new class plus a line in {@code
 * META-INF/services/bg.tuvarna.timetable.planning.control.PlanningConstraint}; no existing class
 * changes. Level and weight come from configuration through {@link ConstraintWeights}, so an
 * implementation penalizes with weight one.
 */
public interface PlanningConstraint {

  /** The constraint name: the {@link Rule} id for the built-in rules, and the configuration key. */
  String id();

  /** Builds the constraint stream; its name must be {@link #id()}. */
  Constraint define(ConstraintFactory factory);

  /** The rule this constraint implements, or empty for one outside the {@link Rule} catalogue. */
  default Optional<Rule> rule() {
    return Rule.byId(id());
  }

  /**
   * True for a rule of the exam solver (ADR 0012): {@code ExamConstraintProvider} collects those,
   * {@link TimetableConstraintProvider} the others.
   */
  default boolean forExams() {
    return false;
  }
}
