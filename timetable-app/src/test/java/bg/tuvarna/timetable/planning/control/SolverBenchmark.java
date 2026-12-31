package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.solver.Solver;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.impl.solver.DefaultSolver;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.TreeMap;

/**
 * Repeatable solver benchmark of the sample (#52, Q001), not a test: {@code java ...
 * SolverBenchmark [--seeds=0,1,2] [--steps=60000] [--out=benchmark.json] [--label=head]
 * [--weights=student-gaps=SOFT:2,...]}.
 *
 * <p>Every seed solves {@code data/ai-sit.json} with the solver of {@code solverConfig.xml}, the
 * weights of {@code application.properties} (changed by {@code --weights}) and a fixed number of
 * local-search steps. A step limit, not a time limit, ends the search, so the same code, seed and
 * steps give the same score on any machine, however busy; only the time differs. The time limit is
 * a safety net only: a run that reaches it is marked {@code timedOut} and is not reproducible.
 */
final class SolverBenchmark {

  static final List<Long> DEFAULT_SEEDS = List.of(0L, 1L, 2L);

  /**
   * Local-search steps per run: 22 to 53 s on the runners of GitHub (#999). Every seed of the sample
   * reaches 0 hard (3,000 steps leave -24 hard, 40,000 steps -5). Both sides with three seeds take
   * about two to six minutes, inside the 15 minutes of the job.
   */
  static final long DEFAULT_STEPS = 60_000;

  static final long WARM_UP_STEPS = 1000;

  /**
   * Ends a seed that is far too slow. The job limit in {@code benchmark.yml} must leave room for it
   * on every seed of both sides, which {@code tools/benchmark/benchmark.test.mjs} checks.
   */
  static final Duration SAFETY_LIMIT = Duration.ofSeconds(120);

  private static final String PREFIX = "timetable.constraints.";

  private SolverBenchmark() {}

  /** One solved seed. */
  record Run(
      long seed,
      int hard,
      int soft,
      String score,
      long millis,
      long scoreCalculations,
      long scoreCalculationsPerSecond,
      boolean timedOut) {}

  /** The median of the runs; for an even number of runs the mean of the two middle values. */
  record Median(double hard, double soft, double millis) {}

  /** The whole result, written as JSON. */
  record Result(
      String label,
      String data,
      int lessons,
      long steps,
      Map<String, String> weights,
      List<Run> runs,
      Median median) {}

  /** The options of one benchmark. */
  record Options(
      List<Long> seeds, long steps, Path out, String label, Map<String, String> weights) {

    static Options parse(String... args) {
      List<Long> seeds = DEFAULT_SEEDS;
      long steps = DEFAULT_STEPS;
      Path out = null;
      String label = "run";
      Map<String, String> weights = new LinkedHashMap<>();
      for (String arg : args) {
        int eq = arg.indexOf('=');
        if (!arg.startsWith("--") || eq < 0) {
          throw new IllegalArgumentException("Expected --name=value: " + arg);
        }
        String name = arg.substring(2, eq);
        String value = arg.substring(eq + 1).trim();
        switch (name) {
          case "seeds" ->
              seeds = Arrays.stream(value.split(",")).map(String::trim).map(Long::valueOf).toList();
          case "steps" -> steps = Long.parseLong(value);
          case "out" -> out = Path.of(value);
          case "label" -> label = value;
          case "weights" ->
              Arrays.stream(value.split(","))
                  .map(String::trim)
                  .filter(s -> !s.isEmpty())
                  .forEach(s -> {
                    int at = s.indexOf('=');
                    if (at < 0) {
                      throw new IllegalArgumentException("Expected rule=LEVEL:weight: " + s);
                    }
                    weights.put(s.substring(0, at), s.substring(at + 1));
                  });
          default -> throw new IllegalArgumentException("Unknown option --" + name);
        }
      }
      if (seeds.isEmpty() || steps < 1) {
        throw new IllegalArgumentException("Needs at least one seed and one step");
      }
      return new Options(seeds, steps, out, label, weights);
    }
  }

  public static void main(String[] args) throws IOException {
    Options options = Options.parse(args);
    Result result = run(options);
    result
        .runs()
        .forEach(r ->
            System.out.println(
                "seed "
                    + r.seed()
                    + ": "
                    + r.hard()
                    + "hard/"
                    + r.soft()
                    + "soft in "
                    + r.millis()
                    + " ms, "
                    + r.scoreCalculationsPerSecond()
                    + " score calculations/s"
                    + (r.timedOut() ? ", TIMED OUT" : "")));
    System.out.println(
        "median: "
            + result.median().hard()
            + "hard/"
            + result.median().soft()
            + "soft in "
            + result.median().millis()
            + " ms ("
            + result.label()
            + ", "
            + result.steps()
            + " steps)");
    if (options.out() != null) {
      Fixtures.mapper().writerWithDefaultPrettyPrinter().writeValue(options.out().toFile(), result);
      System.out.println("written to " + options.out());
    }
    if (result.runs().stream().anyMatch(Run::timedOut)) {
      System.exit(3);
    }
  }

  /** Solves the sample once per seed. */
  static Result run(Options options) {
    ImportResult imported =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    Map<String, String> weights = weights(applicationProperties(), options.weights());
    DailyHoursLimits limits = SampleSolveRun.dailyHoursLimits(null);
    // Warms up the JIT, so that the first seed is not slower than the others; not recorded.
    var unused = solve(problem(imported, weights, limits), 0, WARM_UP_STEPS);
    List<Run> runs = new ArrayList<>();
    for (long seed : options.seeds()) {
      runs.add(solve(problem(imported, weights, limits), seed, options.steps()));
    }
    return new Result(
        options.label(),
        Fixtures.SAMPLE.getFileName().toString(),
        imported.lessons().size(),
        options.steps(),
        weights,
        runs,
        median(runs));
  }

  static Run solve(Timetable problem, long seed, long steps) {
    Solver<Timetable> solver =
        SolverFactory.<Timetable>create(SampleSolveRun.solverConfig(SAFETY_LIMIT, seed, steps))
            .buildSolver();
    long start = System.nanoTime();
    Timetable solved = solver.solve(problem);
    long millis = Duration.ofNanos(System.nanoTime() - start).toMillis();
    long calculations = 0;
    long speed = 0;
    if (solver instanceof DefaultSolver<Timetable> s) {
      calculations = s.getScoreCalculationCount();
      speed = s.getScoreCalculationSpeed();
    }
    var score = Objects.requireNonNull(solved.getScore(), "score");
    return new Run(
        seed,
        score.hardScore(),
        score.softScore(),
        score.toString(),
        millis,
        calculations,
        speed,
        millis >= SAFETY_LIMIT.toMillis());
  }

  static Timetable problem(
      ImportResult imported, Map<String, String> weights, DailyHoursLimits limits) {
    Map<String, ConstraintWeights.Setting> settings = new LinkedHashMap<>();
    weights.forEach((id, setting) -> settings.put(id, setting(id, setting)));
    Timetable problem =
        ProblemBuilder.build(
            imported.lessons(),
            imported.teachers(),
            Fixtures.rooms(),
            new ConstraintWeights(settings).overrides());
    problem.setDailyHoursLimits(limits);
    problem.setTeacherHoursLimit(SampleSolveRun.teacherHoursLimit());
    return problem;
  }

  /**
   * The weekly rules of {@code properties} ({@code timetable.constraints.<id>.level|weight}) as
   * {@code LEVEL:weight} by rule id, sorted, with {@code overrides} replacing them; exam rules are
   * left out.
   */
  static Map<String, String> weights(Properties properties, Map<String, String> overrides) {
    Map<String, String> weights = new TreeMap<>();
    for (String key : properties.stringPropertyNames()) {
      if (!key.startsWith(PREFIX)) {
        continue;
      }
      String rest = key.substring(PREFIX.length());
      int dot = rest.lastIndexOf('.');
      String id = dot < 0 ? rest : rest.substring(0, dot);
      if (id.startsWith(ConstraintWeights.EXAM_PREFIX)) {
        continue;
      }
      Rule rule =
          Rule.byId(id).orElseThrow(() -> new IllegalArgumentException("Unknown constraint " + id));
      String level = properties.getProperty(PREFIX + id + ".level", rule.defaultLevel().name());
      String weight = properties.getProperty(PREFIX + id + ".weight", "1");
      weights.put(id, level.trim() + ":" + weight.trim());
    }
    overrides.forEach((id, setting) -> {
      setting(id, setting);
      weights.put(id, setting);
    });
    return weights;
  }

  /** {@code LEVEL:weight}, for example {@code SOFT:2}. */
  static ConstraintWeights.Setting setting(String id, String value) {
    String[] parts = value.split(":");
    if (parts.length != 2) {
      throw new IllegalArgumentException("Expected LEVEL:weight for " + id + ": " + value);
    }
    if (Rule.byId(id).isEmpty()) {
      throw new IllegalArgumentException("Unknown constraint " + id);
    }
    return new ConstraintWeights.Setting(
        Rule.Level.valueOf(parts[0].trim()), Integer.parseInt(parts[1].trim()));
  }

  static Median median(List<Run> runs) {
    return new Median(
        median(runs.stream().mapToDouble(Run::hard).toArray()),
        median(runs.stream().mapToDouble(Run::soft).toArray()),
        median(runs.stream().mapToDouble(Run::millis).toArray()));
  }

  static double median(double[] values) {
    double[] sorted = values.clone();
    Arrays.sort(sorted);
    int mid = sorted.length / 2;
    return sorted.length % 2 == 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  static Properties applicationProperties() {
    Properties properties = new Properties();
    try (InputStream in =
        Objects.requireNonNull(
            SolverBenchmark.class.getClassLoader().getResourceAsStream("application.properties"),
            "application.properties")) {
      properties.load(new InputStreamReader(in, StandardCharsets.UTF_8));
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
    return properties;
  }

  /** Reads a written result back, for the tests. */
  static Result read(Path file) throws IOException {
    return Fixtures.mapper().readValue(Files.readString(file), Result.class);
  }
}
