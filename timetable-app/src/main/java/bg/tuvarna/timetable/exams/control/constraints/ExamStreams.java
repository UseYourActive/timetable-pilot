package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import ai.timefold.solver.core.api.score.stream.bi.BiConstraintStream;
import ai.timefold.solver.core.api.score.stream.bi.BiJoiner;
import ai.timefold.solver.core.api.score.stream.tri.TriConstraintStream;
import ai.timefold.solver.core.api.score.stream.uni.UniConstraintStream;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import java.util.function.Predicate;

/**
 * Streams used by several exam rules. Timefold shares a stream node only when the same function
 * instances build it, so these are constants (ADR 0008).
 */
final class ExamStreams {

  private ExamStreams() {}

  /**
   * An exam with a slot. Time rules count an exam as soon as its slot is set, so the construction
   * heuristic (slot first, then room; see examSolverConfig.xml) sees conflicts when it picks the
   * slot. Room rules wait for the room.
   */
  private static final Predicate<Exam> PLACED = exam -> exam.getSlot() != null;

  private static final BiJoiner<Exam, Exam> SHARE_STUDENTS =
      Joiners.filtering(
          (first, second) ->
              !first.getSitting().equals(second.getSitting())
                  && first.sharesStudentsWith(second));

  /** Every exam that has a slot. */
  static UniConstraintStream<Exam> placed(ConstraintFactory factory) {
    return factory.forEachIncludingUnassigned(Exam.class).filter(PLACED);
  }

  /**
   * Pairs of placed exams of different sittings with a student in common (rules E2, E3, E13). Both
   * exams of a pair are placed.
   */
  static BiConstraintStream<Exam, Exam> groupPairs(ConstraintFactory factory) {
    return placed(factory)
        .join(
            placed(factory),
            Joiners.lessThan(Exam::getId),
            SHARE_STUDENTS);
  }

  /** {@link #groupPairs} with the session, for the minimum gap. */
  static TriConstraintStream<Exam, Exam, ExamSession> groupPairsInSession(
      ConstraintFactory factory) {
    return groupPairs(factory).join(ExamSession.class);
  }
}
