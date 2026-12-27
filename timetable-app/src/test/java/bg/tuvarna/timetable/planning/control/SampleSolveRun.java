package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.config.localsearch.LocalSearchPhaseConfig;
import ai.timefold.solver.core.config.solver.SolverConfig;
import ai.timefold.solver.core.config.solver.termination.TerminationConfig;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;

/**
 * Manual benchmark (not a test): {@code java ... SampleSolveRun [seconds] [export.json]}. Without a
 * file it solves data/ai-sit.json.
 *
 * <p>System properties (#220): {@code -Dseed=<long>} fixes the random seed (default: the default
 * seed of Timefold); {@code -Ddaily-hours.limits=<specialty;course;hours,...>} replaces the R6
 * limits of {@code application.properties} ({@code Корабоводене;4;6} gives the old fixed 6 hours);
 * {@code -Dsteps=<n>} ends local search after n steps, so that a run is reproducible.
 */
final class SampleSolveRun {

  static final String LIMITS_PROPERTY = "daily-hours.limits";

  private SampleSolveRun() {}

  public static void main(String[] args) throws IOException {
    long seconds = Long.parseLong(args.length > 0 ? args[0] : "60");
    PerfokartaExport export =
        args.length > 1
            ? Fixtures.mapper().readValue(new File(args[1]), PerfokartaExport.class)
            : Fixtures.sampleExport();
    Long seed = longProperty("seed");
    Long steps = longProperty("steps");
    DailyHoursLimits limits = dailyHoursLimits(System.getProperty(LIMITS_PROPERTY));
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(export);
    System.out.println(result.counts());
    System.out.println(result.warnings().size() + " warnings");
    result.warnings().stream().limit(10).forEach(w -> System.out.println("W " + w));
    Timetable problem = problem(result, limits);
    SolverFactory<Timetable> factory =
        SolverFactory.create(solverConfig(Duration.ofSeconds(seconds), seed, steps));
    Timetable solved = factory.buildSolver().solve(problem);
    System.out.println(
        "SCORE "
            + solved.getScore()
            + ", unplaced "
            + solved.getLessons().stream().filter(l -> !l.isAssigned()).count()
            + ", seed "
            + (seed == null ? "default" : seed)
            + ", time limit "
            + seconds
            + " s"
            + (steps == null ? "" : ", steps " + steps)
            + ", limits "
            + describe(limits));
    ViolationExplainer.explain(
            SolutionManager.<Timetable, HardSoftScore>create(factory).analyze(solved))
        .forEach(v ->
            System.out.println(
                v.rule().id() + " " + v.score() + " x" + v.matches() + " " + v.examples()));
  }

  /** The problem of an import, with the weights of the benchmark and the given R6 limits. */
  static Timetable problem(ImportResult result, DailyHoursLimits limits) {
    Timetable problem =
        ProblemBuilder.build(
            result.lessons(),
            result.teachers(),
            Fixtures.rooms(),
            new ConstraintWeights(
                    Map.of(
                        "lectures-only-day",
                        new ConstraintWeights.Setting(Rule.Level.SOFT, 20),
                        "sport-last",
                        new ConstraintWeights.Setting(Rule.Level.SOFT, 20),
                        "student-gaps",
                        new ConstraintWeights.Setting(Rule.Level.SOFT, 2)))
                .overrides());
    problem.setDailyHoursLimits(limits);
    return problem;
  }

  /**
   * The solver of {@code solverConfig.xml} with a time limit, an optional seed and an optional step
   * limit of local search.
   */
  static SolverConfig solverConfig(Duration timeLimit, Long seed, Long steps) {
    SolverConfig config =
        SolverConfig.createFromXmlResource("solverConfig.xml")
            .withSolutionClass(Timetable.class)
            .withEntityClasses(Lesson.class)
            .withConstraintProviderClass(TimetableConstraintProvider.class)
            .withTerminationSpentLimit(timeLimit);
    if (seed != null) {
      config.setRandomSeed(seed);
    }
    if (steps != null) {
      config.getPhaseConfigList().stream()
          .filter(LocalSearchPhaseConfig.class::isInstance)
          .forEach(p ->
              p.setTerminationConfig(
                  new TerminationConfig().withStepCountLimit(Math.toIntExact(steps))));
    }
    return config;
  }

  /**
   * The R6 limits of the run: the entries of {@code override} ({@code specialty;course;hours,...})
   * or, when it is null, those of {@code application.properties}; checked against the specialties
   * of the reference table.
   *
   * @throws IllegalArgumentException from {@link DailyHoursLimits#parse} for an unknown specialty
   */
  static DailyHoursLimits dailyHoursLimits(String override) {
    Properties properties = applicationProperties();
    int defaultHours =
        Integer.parseInt(properties.getProperty("timetable.daily-hours.default-limit", "6").trim());
    String entries =
        override != null ? override : properties.getProperty("timetable.daily-hours.limits", "");
    List<String> known =
        Fixtures.settings().specialties().stream().map(SpecialtyInfo::name).toList();
    return DailyHoursLimits.parse(
        defaultHours, Arrays.stream(entries.split(",")).map(String::trim).toList(), known);
  }

  static String describe(DailyHoursLimits limits) {
    return "default "
        + limits.defaultHours()
        + (limits.limits().isEmpty()
            ? ""
            : ", "
                + String.join(
                    ", ",
                    limits.limits().stream()
                        .map(l -> l.specialty() + " " + l.course() + ": " + l.hours())
                        .toList()));
  }

  private static Properties applicationProperties() {
    Properties properties = new Properties();
    try (InputStream in =
        Objects.requireNonNull(
            SampleSolveRun.class.getClassLoader().getResourceAsStream("application.properties"),
            "application.properties")) {
      properties.load(new InputStreamReader(in, StandardCharsets.UTF_8));
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
    return properties;
  }

  private static Long longProperty(String name) {
    String value = System.getProperty(name);
    return value == null || value.isBlank() ? null : Long.parseLong(value.trim());
  }
}
