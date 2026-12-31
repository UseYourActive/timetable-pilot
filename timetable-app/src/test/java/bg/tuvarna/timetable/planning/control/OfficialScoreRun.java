package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.analysis.ConstraintAnalysis;
import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.Solver;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.impl.solver.DefaultSolver;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.CalendarDay;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timetable;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * Manual evaluation (not a test, #89): {@code java ... OfficialScoreRun [seconds] [export.json]}.
 * Scores the official timetable ({@code _official} of {@code data/umo/zimen-export.json} by
 * default) with our rules and, when {@code seconds > 0}, solves the same problem for that long and
 * prints both side by side: per rule, the gap hours of teachers and subgroups, their changes of
 * building between classes that follow each other ({@link BuildingChanges}), the teacher days above
 * 8 academic hours ({@link TeacherDays}), and the single-class days and short nights of the
 * subgroups ({@link StudentDays}). The line {@code SPEED} has the score calculations per second of
 * the solve.
 *
 * <p>The weights and R6 limits are those of {@link SampleSolveRun}; {@code -Dseed=<long>} fixes the
 * seed of the solve.
 */
final class OfficialScoreRun {

  static final String DEFAULT_EXPORT = "data/umo/zimen-export.json";

  /** Solves a problem for a number of seconds. */
  @FunctionalInterface
  interface Solve {
    Timetable solve(Timetable problem, long seconds);
  }

  /** The gap hours of a timetable, counted with {@link DayLoad#gapHours}, not with weights. */
  record Gaps(int teacherHours, int groupHours) {}

  private OfficialScoreRun() {}

  public static void main(String[] args) throws IOException {
    long seconds = Long.parseLong(args.length > 0 ? args[0] : "0");
    Path file = args.length > 1 ? Path.of(args[1]) : Fixtures.locateFile(DEFAULT_EXPORT);
    JsonNode raw = Fixtures.mapper().readTree(file.toFile());
    run(raw, seconds, OfficialScoreRun::solve, System.out);
  }

  /**
   * Scores the official timetable of {@code raw} and, when {@code seconds > 0}, a solved one.
   *
   * @return false when the export has no official placements ("no official data")
   */
  static boolean run(JsonNode raw, long seconds, Solve solve, PrintStream out) throws IOException {
    Map<String, OfficialTimetable.Official> official = OfficialTimetable.read(raw);
    if (official.isEmpty()) {
      out.println("no official data");
      return false;
    }
    PerfokartaExport export = Fixtures.mapper().treeToValue(raw, PerfokartaExport.class);
    List<Room> rooms = Fixtures.rooms();
    ImportResult result = new LessonAssembler(Fixtures.settings(), rooms).assemble(export);
    DailyHoursLimits limits =
        SampleSolveRun.dailyHoursLimits(System.getProperty(SampleSolveRun.LIMITS_PROPERTY));
    OfficialTimetable.Result placed =
        OfficialTimetable.build(SampleSolveRun.problem(result, limits), official, rooms);
    ScoreAnalysis<HardSoftScore> officialScore = analyze(placed.timetable());
    OfficialTimetable.Counts counts = placed.counts();
    out.println(
        "OFFICIAL "
            + officialScore.score()
            + ": "
            + counts.total()
            + " classes, placed "
            + counts.placed()
            + ", time without room (noRoom) "
            + counts.noRoom()
            + ", unplaced: noOfficial "
            + counts.noOfficial()
            + ", badSlot "
            + counts.badSlot()
            + "; other official length (lengthDiffers) "
            + counts.lengthDiffers());
    Timetable generated = null;
    ScoreAnalysis<HardSoftScore> generatedScore = null;
    if (seconds > 0) {
      generated = solve.solve(SampleSolveRun.problem(result, limits), seconds);
      generatedScore = analyze(generated);
      out.println(
          "GENERATED "
              + generatedScore.score()
              + " after "
              + seconds
              + " s, unplaced "
              + generated.getLessons().stream().filter(l -> !l.isAssigned()).count());
    }
    table(officialScore, generatedScore, out);
    Gaps officialGaps = gaps(placed.timetable());
    Gaps generatedGaps = generated == null ? null : gaps(generated);
    out.println(
        gapLine(
            "teacher gap hours",
            officialGaps.teacherHours(),
            generatedGaps == null ? null : generatedGaps.teacherHours()));
    out.println(
        gapLine(
            "group gap hours",
            officialGaps.groupHours(),
            generatedGaps == null ? null : generatedGaps.groupHours()));
    BuildingChanges was = BuildingChanges.of(placed.timetable());
    BuildingChanges now = generated == null ? null : BuildingChanges.of(generated);
    out.println(changeLine("groups", was.groups(), now == null ? null : now.groups()));
    out.println(changeLine("teachers", was.teachers(), now == null ? null : now.teachers()));
    out.println(
        "teacher days above "
            + TeacherDays.LIMIT
            + " hours: official "
            + TeacherDays.of(placed.timetable())
            + (generated == null ? "" : ", generated " + TeacherDays.of(generated)));
    for (boolean withSport : new boolean[] {false, true}) {
      dayLines(placed.timetable(), generated, withSport, out);
    }
    return true;
  }

  private static String changeLine(
      String who, BuildingChanges.Pairs official, BuildingChanges.@Nullable Pairs generated) {
    return "building changes, "
        + who
        + ": official "
        + official
        + (generated == null ? "" : ", generated " + generated);
  }

  /** The single-class days and short nights of both sides, with or without the sport classes. */
  private static void dayLines(
      Timetable official, @Nullable Timetable generated, boolean withSport, PrintStream out) {
    String sport = withSport ? "with sport" : "without sport";
    StudentDays was = StudentDays.of(official, withSport);
    StudentDays now = generated == null ? null : StudentDays.of(generated, withSport);
    out.println(
        "single-class days, "
            + sport
            + ": official "
            + singleClassDays(was)
            + (now == null ? "" : ", generated " + singleClassDays(now)));
    out.println(
        "short nights, "
            + sport
            + ": official "
            + was.shortNights()
            + (now == null ? "" : ", generated " + now.shortNights()));
  }

  private static String singleClassDays(StudentDays days) {
    return String.format(
        Locale.ROOT, "%d of %d (%.1f %%)", days.singleClass(), days.days(), days.share());
  }

  static String gapLine(String name, int official, @Nullable Integer generated) {
    return generated == null
        ? String.format("%-29s %8d", name, official)
        : String.format(
            "%-29s %8d %12s %8d %12s %+8d",
            name, official, "", generated, "", generated - official);
  }

  /** One line per rule: matches and score of the official and the generated timetable. */
  static void table(
      ScoreAnalysis<HardSoftScore> official,
      @Nullable ScoreAnalysis<HardSoftScore> generated,
      PrintStream out) {
    table(official, generated, "official", out);
  }

  /** The same with the heading of the first column of matches. */
  static void table(
      ScoreAnalysis<HardSoftScore> official,
      @Nullable ScoreAnalysis<HardSoftScore> generated,
      String heading,
      PrintStream out) {
    Map<String, ConstraintAnalysis<HardSoftScore>> was = byName(official);
    Map<String, ConstraintAnalysis<HardSoftScore>> now =
        generated == null ? Map.of() : byName(generated);
    String header = String.format("%-24s %-4s %8s %12s", "rule", "spec", heading, "score");
    out.println(
        generated == null
            ? header
            : header + String.format(" %8s %12s %8s %12s", "generated", "score", "diff", "score"));
    for (Rule rule : Rule.values()) {
      ConstraintAnalysis<HardSoftScore> o = was.get(rule.id());
      ConstraintAnalysis<HardSoftScore> g = now.get(rule.id());
      out.println(
          row(
              rule.id(),
              rule.specRule(),
              o == null ? 0 : o.matchCount(),
              o == null ? HardSoftScore.ZERO : o.score(),
              generated == null ? null : g == null ? HardSoftScore.ZERO : g.score(),
              generated == null ? null : g == null ? 0 : g.matchCount()));
    }
  }

  private static String row(
      String name,
      String spec,
      int officialMatches,
      @Nullable HardSoftScore officialScore,
      @Nullable HardSoftScore generatedScore,
      @Nullable Integer generatedMatches) {
    String o = officialScore == null ? "" : officialScore.toShortString();
    if (generatedMatches == null) {
      return String.format("%-24s %-4s %8d %12s", name, spec, officialMatches, o);
    }
    String g = generatedScore == null ? "" : generatedScore.toShortString();
    String d =
        officialScore == null || generatedScore == null
            ? ""
            : generatedScore.subtract(officialScore).toShortString();
    return String.format(
        "%-24s %-4s %8d %12s %8d %12s %+8d %12s",
        name, spec, officialMatches, o, generatedMatches, g, generatedMatches - officialMatches, d);
  }

  /**
   * Total idle hours per teacher and day and per subgroup and day, over the classes with a
   * timeslot, as R13 counts them.
   */
  static Gaps gaps(Timetable timetable) {
    List<Lesson> timed =
        timetable.getLessons().stream().filter(l -> l.getTimeslot() != null).toList();
    Map<List<Object>, List<Lesson>> teacherDays =
        timed.stream()
            .collect(
                Collectors.groupingBy(
                    l -> List.<Object>of(l.getTeacher().id(), l.getCalendarDay()),
                    LinkedHashMap::new,
                    Collectors.toList()));
    Map<StudentGroup, Map<CalendarDay, List<Lesson>>> groupDays = new LinkedHashMap<>();
    for (Lesson lesson : timed) {
      CalendarDay day = lesson.getCalendarDay();
      lesson
          .getGroups()
          .forEach(group ->
              groupDays
                  .computeIfAbsent(group, k -> new LinkedHashMap<>())
                  .computeIfAbsent(day, k -> new ArrayList<>())
                  .add(lesson));
    }
    int teacherHours = teacherDays.values().stream().mapToInt(DayLoad::gapHours).sum();
    int groupHours = 0;
    for (var days : groupDays.entrySet()) {
      for (List<Lesson> day : days.getValue().values()) {
        groupHours += DayLoad.gapHours(day, days.getKey());
      }
    }
    return new Gaps(teacherHours, groupHours);
  }

  private static Map<String, ConstraintAnalysis<HardSoftScore>> byName(
      ScoreAnalysis<HardSoftScore> analysis) {
    return analysis.constraintAnalyses().stream()
        .collect(
            Collectors.toMap(
                c -> c.constraintRef().constraintName(), Function.identity(), (a, b) -> a));
  }

  /** Scores a timetable as it is; creating the factory builds no solver. */
  static ScoreAnalysis<HardSoftScore> analyze(Timetable timetable) {
    SolverFactory<Timetable> factory =
        SolverFactory.create(SampleSolveRun.solverConfig(Duration.ofSeconds(1), null, null));
    return SolutionManager.<Timetable, HardSoftScore>create(factory).analyze(timetable);
  }

  private static Timetable solve(Timetable problem, long seconds) {
    String seed = System.getProperty("seed");
    SolverFactory<Timetable> factory =
        SolverFactory.create(
            SampleSolveRun.solverConfig(
                Duration.ofSeconds(seconds),
                seed == null || seed.isBlank() ? null : Long.parseLong(seed.trim()),
                null));
    Solver<Timetable> solver = factory.buildSolver();
    Timetable solved = solver.solve(problem);
    if (solver instanceof DefaultSolver<Timetable> speed) {
      System.out.println("SPEED " + speed.getScoreCalculationSpeed() + " score calculations/s");
    }
    return solved;
  }
}
