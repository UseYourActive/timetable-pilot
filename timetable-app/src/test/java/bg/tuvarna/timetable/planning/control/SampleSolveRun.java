package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.config.solver.SolverConfig;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.Duration;

/** Manual benchmark (not a test): java ... SampleSolveRun [seconds]. */
final class SampleSolveRun {
  private SampleSolveRun() {}

  public static void main(String[] args) {
    var result =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());
    Timetable problem =
        ProblemBuilder.build(
            result.lessons(),
            result.teachers(),
            Fixtures.rooms(),
            ConstraintWeights.defaults().overrides());
    SolverFactory<Timetable> factory =
        SolverFactory.create(
            new SolverConfig()
                .withSolutionClass(Timetable.class)
                .withEntityClasses(Lesson.class)
                .withConstraintProviderClass(TimetableConstraintProvider.class)
                .withTerminationSpentLimit(
                    Duration.ofSeconds(Long.parseLong(args.length > 0 ? args[0] : "60"))));
    Timetable solved = factory.buildSolver().solve(problem);
    System.out.println("SCORE " + solved.getScore());
    ViolationExplainer.explain(
            SolutionManager.<Timetable, HardSoftScore>create(factory).analyze(solved))
        .forEach(v ->
            System.out.println(
                v.rule().id() + " " + v.score() + " x" + v.matches() + " " + v.examples()));
  }
}
