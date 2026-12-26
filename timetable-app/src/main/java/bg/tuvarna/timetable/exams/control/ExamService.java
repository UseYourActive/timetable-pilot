package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.ScoreAnalysisFetchPolicy;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverConfigOverride;
import ai.timefold.solver.core.api.solver.SolverManager;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import bg.tuvarna.timetable.planning.entity.Room;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Named;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutionException;

/**
 * Solves exam sessions with the solver named {@code exams} (ADR 0012). Runs, storage and REST
 * endpoints come with #37; this is the part they call.
 */
@ApplicationScoped
public class ExamService {

  private final SolverManager<ExamSchedule, UUID> solverManager;
  private final SolutionManager<ExamSchedule, HardSoftScore> solutionManager;
  private final ExamGaps gaps;
  private final ExamConstraintWeights weights;

  public ExamService(
      @Named("exams") SolverManager<ExamSchedule, UUID> solverManager,
      ExamGaps gaps,
      ExamConstraintWeights weights) {
    this.solverManager = solverManager;
    this.solutionManager = SolutionManager.create(solverManager);
    this.gaps = gaps;
    this.weights = weights;
  }

  /** The solver's problem for a session document, with the configured gaps and weights. */
  public ExamSchedule problem(ExamSessionInput input, List<Room> rooms) {
    return ExamProblemBuilder.build(input, rooms, gaps, weights);
  }

  /**
   * Solves a session and waits for the result.
   *
   * @param input the session document
   * @param rooms the room catalog
   * @param limit the time limit
   */
  public ExamSchedule solve(ExamSessionInput input, List<Room> rooms, Duration limit) {
    try {
      return solverManager
          .solveBuilder()
          .withProblemId(UUID.randomUUID())
          .withProblem(problem(input, rooms))
          .withConfigOverride(
              new SolverConfigOverride<ExamSchedule>().withTerminationSpentLimit(limit))
          .run()
          .getFinalBestSolution();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("Exam solving was interrupted", e);
    } catch (ExecutionException e) {
      throw new IllegalStateException("Exam solving failed", e.getCause());
    }
  }

  /** The teachers' wishes the schedule does not meet, each with the reason (F9). */
  public List<IgnoredPreference> ignoredPreferences(ExamSchedule schedule) {
    return PreferenceExplainer.explain(
        schedule, s -> solutionManager.analyze(s, ScoreAnalysisFetchPolicy.FETCH_SHALLOW));
  }

  /** Every broken rule with its level, count and example exams, hard ones first (F15). */
  public List<ExamViolation> explain(ExamSchedule schedule) {
    return ExamExplainer.explain(solutionManager.analyze(schedule));
  }
}
