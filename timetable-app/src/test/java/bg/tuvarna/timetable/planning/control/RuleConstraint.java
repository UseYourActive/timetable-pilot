package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import bg.tuvarna.timetable.planning.entity.Rule;
import java.util.function.BiFunction;

/** Lets a ConstraintVerifier test reach one rule's constraint through the provider. */
final class RuleConstraint {
  private RuleConstraint() {}

  /** The constraint of the rule, as the provider discovered it. */
  static BiFunction<TimetableConstraintProvider, ConstraintFactory, Constraint> rule(Rule rule) {
    return (provider, factory) ->
        provider.constraints().stream()
            .filter(constraint -> constraint.id().equals(rule.id()))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No constraint for " + rule.id()))
            .define(factory);
  }
}
