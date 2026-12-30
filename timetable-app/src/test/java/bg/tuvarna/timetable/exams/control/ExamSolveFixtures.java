package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.solver.SolverManager;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.time.Duration;
import java.util.UUID;

/** Exam inputs and a service on the real solver configuration, for solve tests and runs. */
final class ExamSolveFixtures {
  private ExamSolveFixtures() {}

  static final Path SYNTHETIC =
      Fixtures.SAMPLE.resolveSibling("synthetic/exam-session-regular.json");
  static final Path OFFICIAL = Fixtures.SAMPLE.resolveSibling("umo/exams/exams.json");

  static ExamSessionInput synthetic() {
    try {
      return Fixtures.mapper().readValue(SYNTHETIC.toFile(), ExamSessionInput.class);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  static JsonNode official() {
    try {
      return Fixtures.mapper().readTree(OFFICIAL.toFile());
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** A service on the exam solver XML; the run's time limit overrides the one given here. */
  static ExamService service() {
    return service(defaultWeights());
  }

  /** The same service with other levels and weights of the rules. */
  static ExamService service(ExamConstraintWeights weights) {
    SolverManager<ExamSchedule, UUID> manager =
        SolverManager.create(ExamSolving.factory(Duration.ofSeconds(60)));
    return new ExamService(manager, ExamGaps.defaults(), weights);
  }

  /** The weights of application.properties. */
  static ExamConstraintWeights defaultWeights() {
    return new ExamConstraintWeights(
        java.util.Map.of(
            "exam-spread",
            new bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting(
                bg.tuvarna.timetable.planning.entity.Rule.Level.SOFT, 2),
            "exam-teacher-daily-load",
            new bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting(
                bg.tuvarna.timetable.planning.entity.Rule.Level.SOFT, 3),
            "exam-teacher-unwanted",
            new bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting(
                bg.tuvarna.timetable.planning.entity.Rule.Level.SOFT, 10),
            "exam-teacher-preferred",
            new bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting(
                bg.tuvarna.timetable.planning.entity.Rule.Level.SOFT, 5),
            "exam-teacher-weekly-class",
            new bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting(
                bg.tuvarna.timetable.planning.entity.Rule.Level.SOFT, 20)));
  }
}
