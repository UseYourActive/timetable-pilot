package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.config.solver.SolverConfig;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import java.time.Duration;

/** The exam solver outside Quarkus, for tests and manual runs: the same XML as the named solver. */
public final class ExamSolving {

  /** The solver configuration of the {@code exams} solver. */
  public static final String CONFIG = "examSolverConfig.xml";

  private ExamSolving() {}

  /** A solver factory that stops after the given time. */
  public static SolverFactory<ExamSchedule> factory(Duration limit) {
    return SolverFactory.create(
        SolverConfig.createFromXmlResource(CONFIG).withTerminationSpentLimit(limit));
  }
}
