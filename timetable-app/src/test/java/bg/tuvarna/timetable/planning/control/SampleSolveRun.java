package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.Solver;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.config.localsearch.LocalSearchPhaseConfig;
import ai.timefold.solver.core.config.solver.SolverConfig;
import ai.timefold.solver.core.config.solver.termination.TerminationConfig;
import ai.timefold.solver.core.impl.solver.DefaultSolver;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.TeacherHoursLimit;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.settings.entity.PublicHolidays;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.io.UncheckedIOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Properties;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.jspecify.annotations.Nullable;

/**
 * Manual benchmark (not a test): {@code java ... SampleSolveRun [seconds] [export.json]}. Without a
 * file it solves data/ai-sit.json.
 *
 * <p>System properties (#220): {@code -Dseed=<long>} fixes the random seed (default: the default
 * seed of Timefold); {@code -Ddaily-hours.limits=<specialty;course;hours,...>} replaces the R6
 * limits of {@code application.properties} ({@code Корабоводене;4;6} gives the old fixed 6 hours);
 * {@code -Dsteps=<n>} ends local search after n steps, so that a run is reproducible.
 *
 * <p>{@code -Dmarks=300,600,1200} (#596) also prints the best timetable after each of these seconds
 * and at the end: score, every rule and the gap hours. One run gives the whole curve; the analysis
 * is made after the solve, so it takes no solver time.
 *
 * <p>{@code -Dpart-time=true} (#852) adds the part-time classes of the file, built as on the
 * server: on the dates of the period in {@code application.properties} without the public holidays,
 * with the absences of the teachers. The run then also names the teachers with too few free blocks.
 *
 * <p>The line {@code SPEED} (#597) has the score calculations per second of the run, the line
 * {@code TEACHER DAYS} (#996) the teacher days above 8 academic hours.
 */
final class SampleSolveRun {

  static final String LIMITS_PROPERTY = "daily-hours.limits";

  static final String MARKS_PROPERTY = "marks";

  static final String PART_TIME_PROPERTY = "part-time";

  private SampleSolveRun() {}

  /**
   * Keeps the best timetable at each mark. The solver hands out a copy of its own at every
   * improvement, so keeping the reference is enough.
   */
  static final class Curve {

    private final List<Long> marks;
    private final Map<Long, Timetable> best = new HashMap<>();

    Curve(List<Long> marks) {
      this.marks = List.copyOf(marks);
    }

    /** A new best timetable, found {@code millis} after the start of the solve. */
    void improved(long millis, Timetable timetable) {
      marks.stream()
          .filter(mark -> millis <= Duration.ofSeconds(mark).toMillis())
          .forEach(mark -> best.put(mark, timetable));
    }

    /** The best timetable at the mark; null when the first placement was not finished by then. */
    @Nullable Timetable at(long mark) {
      return best.get(mark);
    }

    void print(PrintStream out) {
      marks.forEach(mark -> block("MARK " + mark + " s", at(mark), out));
    }
  }

  public static void main(String[] args) throws IOException {
    long seconds = Long.parseLong(args.length > 0 ? args[0] : "60");
    List<Long> marks = marks(System.getProperty(MARKS_PROPERTY), seconds);
    PerfokartaExport export =
        args.length > 1
            ? Fixtures.mapper().readValue(new File(args[1]), PerfokartaExport.class)
            : Fixtures.sampleExport();
    Long seed = longProperty("seed");
    Long steps = longProperty("steps");
    boolean partTime = partTime(System.getProperty(PART_TIME_PROPERTY));
    DailyHoursLimits limits = dailyHoursLimits(System.getProperty(LIMITS_PROPERTY));
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(export);
    System.out.println(result.counts());
    System.out.println(result.warnings().size() + " warnings");
    result.warnings().stream().limit(10).forEach(w -> System.out.println("W " + w));
    Timetable problem = problem(result, limits, partTime);
    System.out.println(classes(problem));
    SolverFactory<Timetable> factory =
        SolverFactory.create(solverConfig(Duration.ofSeconds(seconds), seed, steps));
    Solver<Timetable> solver = factory.buildSolver();
    Curve curve = new Curve(marks);
    if (!marks.isEmpty()) {
      solver.addEventListener(
          event -> curve.improved(event.getTimeMillisSpent(), event.getNewBestSolution()));
    }
    Timetable solved = solver.solve(problem);
    curve.print(System.out);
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
    if (solver instanceof DefaultSolver<Timetable> speed) {
      System.out.println("SPEED " + speed.getScoreCalculationSpeed() + " score calculations/s");
    }
    System.out.println(
        "TEACHER DAYS above " + TeacherDays.LIMIT + " hours: " + TeacherDays.of(solved));
    ViolationExplainer.explain(
            SolutionManager.<Timetable, HardSoftScore>create(factory).analyze(solved))
        .forEach(v ->
            System.out.println(
                v.rule().id() + " " + v.score() + " x" + v.matches() + " " + v.examples()));
    if (partTime) {
      shortfalls(solved, System.out);
    }
    if (!marks.isEmpty()) {
      block("END " + seconds + " s", solved, System.out);
    }
  }

  /**
   * The marks of {@code -Dmarks} in rising order, without repeats; none when it is not set.
   *
   * @throws IllegalArgumentException for a mark that is not a positive whole number or not below
   *     the time limit; the message names it
   */
  static List<Long> marks(@Nullable String value, long seconds) {
    if (value == null || value.isBlank()) {
      return List.of();
    }
    return Arrays.stream(value.split(",", -1))
        .map(String::trim)
        .map(mark -> mark(mark, seconds))
        .distinct()
        .sorted()
        .toList();
  }

  private static long mark(String text, long seconds) {
    if (!text.matches("0*[1-9][0-9]*")) {
      throw new IllegalArgumentException(
          "-Dmarks: \"" + text + "\" is not a positive whole number of seconds");
    }
    if (new BigInteger(text).compareTo(BigInteger.valueOf(seconds)) >= 0) {
      throw new IllegalArgumentException(
          "-Dmarks: " + text + " is not below the time limit of " + seconds + " s");
    }
    return Long.parseLong(text);
  }

  /**
   * True for {@code -Dpart-time=true}; false for {@code false} or when it is not set.
   *
   * @throws IllegalArgumentException for any other value; the message names the option and the
   *     value
   */
  static boolean partTime(@Nullable String value) {
    if (value == null || value.equals("false")) {
      return false;
    }
    if (value.equals("true")) {
      return true;
    }
    throw new IllegalArgumentException(
        "-D" + PART_TIME_PROPERTY + ": \"" + value + "\" is neither true nor false");
  }

  /** The number of classes of the problem, weekly and part-time. */
  static String classes(Timetable problem) {
    long dated =
        problem.getLessons().stream()
            .filter(lesson -> lesson.getCandidateTimeslots().stream().anyMatch(Timeslot::isDated))
            .count();
    int all = problem.getLessons().size();
    return "CLASSES " + all + ": " + (all - dated) + " weekly, " + dated + " part-time";
  }

  /** The teachers with more part-time sessions than free blocks in the timetable, one per line. */
  static void shortfalls(Timetable timetable, PrintStream out) {
    List<PartTimeCapacity.Shortfall> shortfalls =
        PartTimeCapacity.of(timetable.getLessons(), timetable.getPartTimePeriods());
    out.println("SHORT " + shortfalls.size() + " teachers without enough part-time blocks");
    shortfalls.forEach(shortfall -> out.println("SHORT " + shortfall.describe()));
  }

  /** One point of the curve: score, score and matches of every rule, and the gap hours. */
  static void block(String title, @Nullable Timetable timetable, PrintStream out) {
    if (timetable == null) {
      out.println(title + ": no timetable yet, the first placement was not finished");
      return;
    }
    out.println(
        title
            + ": "
            + timetable.getScore()
            + ", unplaced "
            + timetable.getLessons().stream().filter(l -> !l.isAssigned()).count());
    OfficialScoreRun.table(OfficialScoreRun.analyze(timetable), null, "matches", out);
    OfficialScoreRun.Gaps gaps = OfficialScoreRun.gaps(timetable);
    out.println(OfficialScoreRun.gapLine("teacher gap hours", gaps.teacherHours(), null));
    out.println(OfficialScoreRun.gapLine("group gap hours", gaps.groupHours(), null));
  }

  /** The problem of the weekly classes of an import, without the part-time ones. */
  static Timetable problem(ImportResult result, DailyHoursLimits limits) {
    return problem(result, limits, false);
  }

  /**
   * The problem of an import, with the weights of the benchmark and the given R6 limits; with
   * {@code partTime} also its part-time classes, as {@code TimetableService} builds them.
   */
  static Timetable problem(ImportResult result, DailyHoursLimits limits, boolean partTime) {
    ConstraintWeightOverrides<HardSoftScore> weights =
        new ConstraintWeights(
                Map.of(
                    "lectures-only-day",
                    new ConstraintWeights.Setting(Rule.Level.SOFT, 20),
                    "sport-last",
                    new ConstraintWeights.Setting(Rule.Level.SOFT, 20),
                    "student-gaps",
                    new ConstraintWeights.Setting(Rule.Level.SOFT, 2),
                    "single-class-day",
                    new ConstraintWeights.Setting(Rule.Level.SOFT, 5),
                    "short-night",
                    new ConstraintWeights.Setting(Rule.Level.SOFT, 5),
                    "building-change",
                    new ConstraintWeights.Setting(Rule.Level.SOFT, 1),
                    "teacher-daily-hours",
                    new ConstraintWeights.Setting(Rule.Level.SOFT, 5)))
            .overrides();
    Timetable problem =
        partTime
            ? ProblemBuilder.build(
                result.lessons(),
                result.partTimeLessons(),
                partTimePeriod(),
                result.absences(),
                result.teachers(),
                Fixtures.rooms(),
                weights)
            : ProblemBuilder.build(result.lessons(), result.teachers(), Fixtures.rooms(), weights);
    problem.setDailyHoursLimits(limits);
    problem.setTeacherHoursLimit(teacherHoursLimit());
    return problem;
  }

  /** The default period of {@code application.properties} without the public holidays in it. */
  private static PartTimePeriod partTimePeriod() {
    Properties properties = applicationProperties();
    LocalDate start = date(properties, "timetable.part-time.start-date");
    LocalDate end = date(properties, "timetable.part-time.end-date");
    Set<LocalDate> holidays =
        IntStream.rangeClosed(start.getYear(), end.getYear())
            .mapToObj(PublicHolidays::of)
            .flatMap(List::stream)
            .flatMap(day -> day.dates().stream())
            .filter(day -> !day.isBefore(start) && !day.isAfter(end))
            .collect(Collectors.toSet());
    return new PartTimePeriod(start, end, holidays)
        .withTermStart(date(properties, "timetable.term.start-date"));
  }

  private static LocalDate date(Properties properties, String name) {
    return LocalDate.parse(Objects.requireNonNull(properties.getProperty(name), name).trim());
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

  /** The daily limit of a teacher (R20) in {@code application.properties}. */
  static TeacherHoursLimit teacherHoursLimit() {
    return new TeacherHoursLimit(
        Integer.parseInt(
            applicationProperties()
                .getProperty("timetable.daily-hours.teacher-limit", "8")
                .trim()));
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
