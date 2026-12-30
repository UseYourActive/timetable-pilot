package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.ScoreAnalysisFetchPolicy;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverConfigOverride;
import ai.timefold.solver.core.api.solver.SolverManager;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.inject.Named;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jspecify.annotations.Nullable;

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
  private final @Nullable CalendarStore calendar;
  private final Duration ignoredWishesLimit;

  @Inject
  public ExamService(
      @Named("exams") SolverManager<ExamSchedule, UUID> solverManager,
      ExamGaps gaps,
      ExamConstraintWeights weights,
      @Nullable CalendarStore calendar,
      @ConfigProperty(name = "timetable.exams.ignored-wishes.time-limit", defaultValue = "PT10S")
          Duration ignoredWishesLimit) {
    this.solverManager = solverManager;
    this.solutionManager = SolutionManager.create(solverManager);
    this.gaps = gaps;
    this.weights = weights;
    this.calendar = calendar;
    this.ignoredWishesLimit = ignoredWishesLimit;
  }

  /** Without an academic calendar: only the closed days of the session document count. */
  ExamService(
      SolverManager<ExamSchedule, UUID> solverManager,
      ExamGaps gaps,
      ExamConstraintWeights weights) {
    this(solverManager, gaps, weights, null, Duration.ofSeconds(10));
  }

  /**
   * The solver's problem for a session document, with the configured gaps and weights. The
   * non-teaching days of the academic calendar are closed days of every session (F6).
   */
  public ExamSchedule problem(ExamSessionInput input, List<Room> rooms) {
    ExamSessionInput.Session session = input.session();
    return ExamProblemBuilder.build(
        input.closedAlsoOn(nonTeachingDays(session.firstDay(), session.lastDay())),
        rooms,
        gaps,
        weights);
  }

  /**
   * The problem to put stored placements back into. It leaves the academic calendar out: a day that
   * became non-teaching after the run must not take its exams away (#534). The session document
   * never changes, so every slot of a stored placement is among the slots of the session. A room
   * that was closed or corrected after the run does not take its exams away either (#891).
   */
  public ExamSchedule problemToRead(ExamSessionInput input, List<Room> rooms) {
    return ExamProblemBuilder.buildToRead(input, rooms, gaps, weights);
  }

  /** The days of the session that are non-teaching in the academic calendar of today (F6). */
  Set<LocalDate> nonTeachingDays(ExamSchedule schedule) {
    ExamSession session = schedule.getSession();
    return Set.copyOf(nonTeachingDays(session.firstDay(), session.lastDay()));
  }

  private Collection<LocalDate> nonTeachingDays(LocalDate first, LocalDate last) {
    return calendar == null ? List.of() : calendar.calendar().datesBetween(first, last);
  }

  /**
   * Solves a session and waits for the result.
   *
   * @param input the session document
   * @param rooms the room catalog
   * @param limit the time limit
   */
  public ExamSchedule solve(ExamSessionInput input, List<Room> rooms, Duration limit) {
    return solve(problem(input, rooms), limit);
  }

  /** Solves a problem of {@link #problem}, such as one with weekly classes, and waits for it. */
  ExamSchedule solve(ExamSchedule problem, Duration limit) {
    try {
      return solverManager
          .solveBuilder()
          .withProblemId(UUID.randomUUID())
          .withProblem(problem)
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

  /**
   * The teachers' wishes the schedule does not meet, each with the reason (F9). A non-teaching day
   * of today's calendar is never named as the better slot. Moves the exams of the schedule while it
   * works, so nobody else may use it meanwhile.
   */
  public List<IgnoredPreference> ignoredPreferences(ExamSchedule schedule) {
    return PreferenceExplainer.explain(
        schedule,
        nonTeachingDays(schedule),
        s -> solutionManager.analyze(s, ScoreAnalysisFetchPolicy.FETCH_SHALLOW),
        ignoredWishesLimit,
        System::nanoTime);
  }

  /** Every broken rule with its level, count and example exams, hard ones first (F15). */
  public List<ExamViolation> explain(ExamSchedule schedule) {
    return ExamExplainer.explain(solutionManager.analyze(schedule));
  }
}
