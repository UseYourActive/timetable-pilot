package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.FRIDAY;
import static java.time.DayOfWeek.MONDAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.test.api.score.stream.ConstraintVerifier;
import bg.tuvarna.timetable.planning.control.constraints.LunchBreak;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.io.IOException;
import java.net.URL;
import java.net.URLClassLoader;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

/** The provider only collects constraints; every rule has exactly one (ADR 0008, Q003). */
class TimetableConstraintProviderTest {

  private final TimetableConstraintProvider provider = new TimetableConstraintProvider();

  @Test
  void every_rule_has_exactly_one_implementation() {
    Map<Rule, Long> implementations =
        provider.constraints().stream()
            .flatMap(constraint -> constraint.rule().stream())
            .collect(Collectors.groupingBy(Function.identity(), Collectors.counting()));

    assertThat(Arrays.stream(Rule.values()))
        .allSatisfy(rule ->
            assertThat(implementations.getOrDefault(rule, 0L))
                .as("implementations of %s", rule.id())
                .isEqualTo(1L));
  }

  @Test
  void the_production_constraints_are_exactly_the_rules() {
    assertThat(provider.constraints())
        .extracting(PlanningConstraint::id)
        .containsExactlyInAnyOrder(
            Arrays.stream(Rule.values()).map(Rule::id).toArray(String[]::new));
  }

  @Test
  void a_constraint_named_differently_from_its_id_is_rejected() {
    PlanningConstraint misnamed =
        new PlanningConstraint() {
          @Override
          public String id() {
            return "misnamed";
          }

          @Override
          public Constraint define(ConstraintFactory factory) {
            return new LunchBreak().define(factory);
          }
        };
    var verifier =
        ConstraintVerifier.build(
            new TimetableConstraintProvider(List.of(misnamed)), Timetable.class, Lesson.class);
    Lesson a = lesson().at(MONDAY, 1).build();

    assertThatThrownBy(() -> verifier.verifyThat().given(a))
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("misnamed");
  }

  @Test
  void two_implementations_of_one_rule_are_rejected() {
    List<PlanningConstraint> duplicated = List.of(new LunchBreak(), new LunchBreak());

    assertThatThrownBy(() -> new TimetableConstraintProvider(duplicated))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining(Rule.LUNCH_BREAK.id());
  }

  @Test
  void a_test_only_constraint_is_discovered_without_changing_another_class() throws IOException {
    URL extension = Objects.requireNonNull(getClass().getClassLoader().getResource("extension/"));
    try (URLClassLoader loader =
        new URLClassLoader(new URL[] {extension}, getClass().getClassLoader())) {
      List<PlanningConstraint> found = TimetableConstraintProvider.discover(loader);

      assertThat(found).extracting(PlanningConstraint::id).contains(FridayClassesExample.ID);
      assertThat(found).hasSize(Rule.values().length + 1);
      assertThat(found)
          .filteredOn(constraint -> constraint.rule().isEmpty())
          .singleElement()
          .isInstanceOf(FridayClassesExample.class);

      var extended = new TimetableConstraintProvider(found);
      var verifier = ConstraintVerifier.build(extended, Timetable.class, Lesson.class);
      Lesson friday = lesson().at(FRIDAY, 1).build();
      Lesson monday = lesson().at(MONDAY, 1).build();
      verifier.verifyThat(byId(FridayClassesExample.ID)).given(friday, monday).penalizesBy(1);
      verifier
          .verifyThat(RuleConstraint.rule(Rule.LUNCH_BREAK))
          .given(friday, monday)
          .penalizesBy(0);
    }
  }

  private static BiFunction<TimetableConstraintProvider, ConstraintFactory, Constraint> byId(
      String id) {
    return (provider, factory) ->
        provider.constraints().stream()
            .filter(constraint -> constraint.id().equals(id))
            .findFirst()
            .orElseThrow()
            .define(factory);
  }
}
