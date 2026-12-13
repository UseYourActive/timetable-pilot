package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.config.solver.SolverConfig;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.io.File;
import java.io.IOException;
import java.time.Duration;

/**
 * Manual benchmark (not a test): {@code java ... SampleSolveRun [seconds] [export.json]}. Without a
 * file it solves data/ai-sit.json.
 */
final class SampleSolveRun {
  private SampleSolveRun() {}

  public static void main(String[] args) throws IOException {
    PerfokartaExport export =
        args.length > 1
            ? Fixtures.mapper().readValue(new File(args[1]), PerfokartaExport.class)
            : Fixtures.sampleExport();
    ImportResult result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(export);
    System.out.println(result.counts());
    System.out.println(result.warnings().size() + " warnings");
    result.warnings().stream().limit(10).forEach(w -> System.out.println("W " + w));
    Timetable problem =
        ProblemBuilder.build(
            result.lessons(),
            result.teachers(),
            Fixtures.rooms(),
            new ConstraintWeights(
                    java.util.Map.of(
                        "lectures-only-day",
                        new ConstraintWeights.Setting(
                            bg.tuvarna.timetable.planning.entity.Rule.Level.SOFT, 20),
                        "sport-last",
                        new ConstraintWeights.Setting(
                            bg.tuvarna.timetable.planning.entity.Rule.Level.SOFT, 20),
                        "student-gaps",
                        new ConstraintWeights.Setting(
                            bg.tuvarna.timetable.planning.entity.Rule.Level.SOFT, 2)))
                .overrides());
    SolverFactory<Timetable> factory =
        SolverFactory.create(
            SolverConfig.createFromXmlResource("solverConfig.xml")
                .withSolutionClass(Timetable.class)
                .withEntityClasses(Lesson.class)
                .withConstraintProviderClass(TimetableConstraintProvider.class)
                .withTerminationSpentLimit(
                    Duration.ofSeconds(Long.parseLong(args.length > 0 ? args[0] : "60"))));
    Timetable solved = factory.buildSolver().solve(problem);
    System.out.println(
        "SCORE "
            + solved.getScore()
            + ", unplaced "
            + solved.getLessons().stream().filter(l -> !l.isAssigned()).count());
    ViolationExplainer.explain(
            SolutionManager.<Timetable, HardSoftScore>create(factory).analyze(solved))
        .forEach(v ->
            System.out.println(
                v.rule().id() + " " + v.score() + " x" + v.matches() + " " + v.examples()));
  }
}
