package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.solver.SolverFactory;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.Duration;
import org.junit.jupiter.api.Test;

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
        .containsExactly(
            new DailyHoursLimits.Limit("ЕОК", 1, 8),
            new DailyHoursLimits.Limit("ИКТ", 1, 8),
            new DailyHoursLimits.Limit("Изкуствен интелект", 1, 8),
            new DailyHoursLimits.Limit("Корабоводене", 4, 9),
            new DailyHoursLimits.Limit("Топлотехника и инвестиционно проектиране", 1, 8));
    assertThat(limits.hoursFor(group("Корабоводене", 4))).isEqualTo(9);
    assertThat(SampleSolveRun.describe(limits)).startsWith("default 6, ЕОК 1: 8");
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
}
