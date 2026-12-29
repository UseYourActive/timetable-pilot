package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.solver.SolverFactory;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** The options of the manual benchmark {@link SampleSolveRun} (#220). */
class SampleSolveRunTest {

  private static StudentGroup group(String specialty, int course) {
    return new StudentGroup(specialty, course, "BULGARIAN", "1", "а");
  }

  @Test
  void without_the_property_the_limits_of_application_properties_apply() {
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits(null);

    assertThat(limits.defaultHours()).isEqualTo(6);
    assertThat(limits.limits())
        .extracting(DailyHoursLimits.Limit::specialty)
        .containsExactly(
            "ЕОК",
            "ИКТ",
            "Изкуствен интелект",
            "Корабоводене",
            "Топлотехника и инвестиционно проектиране");
    assertThat(limits.limits()).allSatisfy(l -> assertThat(l.hours()).isEqualTo(7));
    assertThat(limits.hoursFor(group("Корабоводене", 4))).isEqualTo(7);
    assertThat(SampleSolveRun.describe(limits)).startsWith("default 6, ЕОК 1: 7");
  }

  @Test
  void the_old_limit_gives_six_hours_to_every_subgroup() {
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits("Корабоводене;4;6");

    assertThat(limits.hoursFor(group("Корабоводене", 4))).isEqualTo(6);
    assertThat(limits.hoursFor(group("ЕОК", 1))).isEqualTo(6);
    assertThat(SampleSolveRun.describe(limits)).isEqualTo("default 6, Корабоводене 4: 6");
  }

  @Test
  void an_unknown_specialty_stops_the_run_with_its_name() {
    assertThatThrownBy(() -> SampleSolveRun.dailyHoursLimits("Няма такава;1;7"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Няма такава");
  }

  @Test
  void the_limits_reach_the_problem() {
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits(null);

    assertThat(SampleSolveRun.problem(result, limits).dailyHours()).isEqualTo(limits);
  }

  @Test
  void the_same_seed_and_step_limit_give_the_same_score() {
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits(null);
    SolverFactory<Timetable> factory =
        SolverFactory.create(SampleSolveRun.solverConfig(Duration.ofSeconds(120), 1L, 200L));

    Timetable first = factory.buildSolver().solve(SampleSolveRun.problem(result, limits));
    Timetable second = factory.buildSolver().solve(SampleSolveRun.problem(result, limits));

    assertThat(first.getScore()).isNotNull().isEqualTo(second.getScore());
  }

  private static Timetable timetable() {
    return ProblemBuilder.build(List.of(), List.of(), List.of(), ConstraintWeightOverrides.none());
  }

  @Test
  void without_the_property_there_are_no_marks() {
    assertThat(SampleSolveRun.marks(null, 30)).isEmpty();
    assertThat(SampleSolveRun.marks(" ", 30)).isEmpty();
  }

  @Test
  void marks_are_read_in_rising_order_without_repeats() {
    assertThat(SampleSolveRun.marks("20, 10,20,29", 30)).containsExactly(10L, 20L, 29L);
  }

  @ParameterizedTest
  @ValueSource(strings = {"0", "-5", "1.5", "abc", "30", "31", "99999999999999999999"})
  void a_wrong_mark_stops_the_run_with_its_name(String wrong) {
    assertThatThrownBy(() -> SampleSolveRun.marks("10," + wrong, 30))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining(wrong);
  }

  @Test
  void an_empty_mark_between_commas_stops_the_run() {
    assertThatThrownBy(() -> SampleSolveRun.marks("10,,20", 30))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("\"\" is not a positive whole number");
  }

  @Test
  void each_mark_has_the_newest_timetable_found_by_then() {
    SampleSolveRun.Curve curve = new SampleSolveRun.Curve(List.of(10L, 20L));
    Timetable first = timetable();
    Timetable atTheMark = timetable();
    Timetable later = timetable();
    curve.improved(3_000, first);
    curve.improved(10_000, atTheMark);
    curve.improved(10_001, later);
    curve.improved(20_001, timetable());

    assertThat(curve.at(10)).isSameAs(atTheMark);
    assertThat(curve.at(20)).isSameAs(later);
  }

  @Test
  void a_mark_without_news_repeats_the_mark_before() {
    SampleSolveRun.Curve curve = new SampleSolveRun.Curve(List.of(10L, 20L));
    Timetable only = timetable();
    curve.improved(9_000, only);
    curve.improved(25_000, timetable());

    assertThat(curve.at(10)).isSameAs(only);
    assertThat(curve.at(20)).isSameAs(only);
  }

  @Test
  void a_mark_before_the_first_timetable_says_so() {
    SampleSolveRun.Curve curve = new SampleSolveRun.Curve(List.of(10L));
    curve.improved(12_000, timetable());
    ByteArrayOutputStream out = new ByteArrayOutputStream();

    curve.print(new PrintStream(out, true, StandardCharsets.UTF_8));

    assertThat(curve.at(10)).isNull();
    assertThat(out.toString(StandardCharsets.UTF_8)).startsWith("MARK 10 s: no timetable yet");
  }

  @Test
  void a_block_has_the_score_every_rule_and_the_gap_hours() {
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    Timetable problem = SampleSolveRun.problem(result, SampleSolveRun.dailyHoursLimits(null));
    ByteArrayOutputStream out = new ByteArrayOutputStream();

    SampleSolveRun.block("MARK 10 s", problem, new PrintStream(out, true, StandardCharsets.UTF_8));

    assertThat(out.toString(StandardCharsets.UTF_8))
        .startsWith("MARK 10 s: ")
        .contains("unplaced " + problem.getLessons().size())
        .contains(Arrays.stream(Rule.values()).map(Rule::id).toList())
        .contains("teacher gap hours", "group gap hours");
  }
}
