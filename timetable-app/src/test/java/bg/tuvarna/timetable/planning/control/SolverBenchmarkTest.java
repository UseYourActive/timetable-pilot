package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Path;
import java.util.Map;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** The repeatable benchmark {@link SolverBenchmark} (#52). */
class SolverBenchmarkTest {

  /** Short enough for a unit test; the benchmark itself uses {@link SolverBenchmark#DEFAULT_STEPS}. */
  private static final long STEPS = 300;

  private static SolverBenchmark.Options options(String... args) {
    return SolverBenchmark.Options.parse(args);
  }

  @Test
  void without_options_three_seeds_and_the_default_steps_are_used() {
    SolverBenchmark.Options options = options();

    assertThat(options.seeds()).containsExactly(0L, 1L, 2L);
    assertThat(options.steps()).isEqualTo(SolverBenchmark.DEFAULT_STEPS);
    assertThat(options.out()).isNull();
    assertThat(options.weights()).isEmpty();
  }

  @Test
  void the_options_are_read() {
    SolverBenchmark.Options options =
        options(
            "--seeds=4, 5",
            "--steps=10",
            "--out=x.json",
            "--label=main",
            "--weights=student-gaps=SOFT:20,sport-last=OFF:1");

    assertThat(options.seeds()).containsExactly(4L, 5L);
    assertThat(options.steps()).isEqualTo(10);
    assertThat(options.out()).isEqualTo(Path.of("x.json"));
    assertThat(options.label()).isEqualTo("main");
    assertThat(options.weights())
        .containsExactly(Map.entry("student-gaps", "SOFT:20"), Map.entry("sport-last", "OFF:1"));
  }

  @Test
  void a_wrong_option_stops_the_run() {
    assertThatThrownBy(() -> options("--speed=1")).hasMessageContaining("--speed");
    assertThatThrownBy(() -> options("steps=1")).hasMessageContaining("--name=value");
    assertThatThrownBy(() -> options("--steps=0")).hasMessageContaining("one step");
    assertThatThrownBy(() -> options("--weights=student-gaps")).hasMessageContaining("LEVEL");
  }

  @Test
  void the_weights_come_from_the_properties_and_the_overrides_replace_them() {
    Properties properties = new Properties();
    properties.setProperty("timetable.constraints.student-gaps.weight", "2");
    properties.setProperty("timetable.constraints.lectures-only-day.level", "HARD");
    properties.setProperty("timetable.constraints.exam-spread.weight", "2");
    properties.setProperty("timetable.other", "x");

    assertThat(SolverBenchmark.weights(properties, Map.of()))
        .containsExactly(
            Map.entry("lectures-only-day", "HARD:1"), Map.entry("student-gaps", "SOFT:2"));
    assertThat(SolverBenchmark.weights(properties, Map.of("student-gaps", "SOFT:20")))
        .containsEntry("student-gaps", "SOFT:20");
    assertThatThrownBy(() -> SolverBenchmark.weights(properties, Map.of("nope", "SOFT:1")))
        .hasMessageContaining("nope");
    assertThatThrownBy(() -> SolverBenchmark.weights(properties, Map.of("student-gaps", "SOFT")))
        .hasMessageContaining("LEVEL:weight");
  }

  @Test
  void the_weights_of_application_properties_are_those_of_the_server() {
    assertThat(SolverBenchmark.weights(SolverBenchmark.applicationProperties(), Map.of()))
        .containsEntry("student-gaps", "SOFT:2")
        .containsEntry("lectures-only-day", "SOFT:20")
        .containsEntry("sport-last", "SOFT:20")
        .doesNotContainKey("exam-spread");
  }

  @Test
  void the_median_takes_the_middle_value_or_the_mean_of_the_two_middle_values() {
    assertThat(SolverBenchmark.median(new double[] {-5, -1, -3})).isEqualTo(-3);
    assertThat(SolverBenchmark.median(new double[] {-4, -1, -3, -2})).isEqualTo(-2.5);
  }

  @Test
  void two_runs_with_the_same_seed_and_step_limit_give_the_same_score(@TempDir Path dir)
      throws Exception {
    SolverBenchmark.Result first =
        SolverBenchmark.run(options("--seeds=1", "--steps=" + STEPS));
    SolverBenchmark.Result second =
        SolverBenchmark.run(options("--seeds=1", "--steps=" + STEPS));

    assertThat(first.runs()).hasSize(1);
    SolverBenchmark.Run run = first.runs().get(0);
    assertThat(run.timedOut()).isFalse();
    assertThat(run.scoreCalculations()).isPositive();
    assertThat(second.runs().get(0).score()).isEqualTo(run.score());
    assertThat(first.lessons()).isEqualTo(251);
    assertThat(first.data()).isEqualTo("ai-sit.json");

    Path file = dir.resolve("b.json");
    SolverBenchmark.main(new String[] {"--seeds=1", "--steps=" + STEPS, "--out=" + file});
    SolverBenchmark.Result written = SolverBenchmark.read(file);
    assertThat(written.runs()).extracting(SolverBenchmark.Run::score).containsExactly(run.score());
    assertThat(written.median().soft()).isEqualTo(run.soft());
  }

  @Test
  void a_deliberately_worse_weight_gives_a_lower_soft_score() {
    SolverBenchmark.Result normal = SolverBenchmark.run(options("--seeds=0", "--steps=" + STEPS));
    SolverBenchmark.Result worse =
        SolverBenchmark.run(
            options("--seeds=0", "--steps=" + STEPS, "--weights=student-gaps=SOFT:40"));

    assertThat(worse.weights()).containsEntry("student-gaps", "SOFT:40");
    assertThat(worse.median().soft()).isLessThan(normal.median().soft());
  }
}
