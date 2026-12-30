package bg.tuvarna.timetable.exams.control.constraints;

import ai.timefold.solver.core.api.score.stream.ConstraintCollectors;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.core.api.score.stream.Joiners;
import ai.timefold.solver.core.api.score.stream.bi.BiConstraintStream;
import ai.timefold.solver.core.api.score.stream.bi.BiJoiner;
import ai.timefold.solver.core.api.score.stream.tri.TriConstraintStream;
import ai.timefold.solver.core.api.score.stream.uni.UniConstraintStream;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;
import java.util.Comparator;
import java.util.List;
import java.util.function.BiPredicate;
import java.util.function.Function;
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
      Joiners.filtering((first, second) ->
          !first.getSitting().equals(second.getSitting()) && first.sharesStudentsWith(second));

  private static final BiPredicate<Exam, Exam> BOTH_PLACED =
      (first, second) -> first.getSlot() != null && second.getSlot() != null;

  private static final Function<Exam, List<String>> EXAMINERS = Exam::getExaminers;
  private static final Function<List<String>, Iterable<String>> SELF = list -> list;
  private static final Comparator<Exam> BY_ID = Comparator.comparing(Exam::getId);

  /** Every exam that has a slot. */
  static UniConstraintStream<Exam> placed(ConstraintFactory factory) {
    return factory.forEachIncludingUnassigned(Exam.class).filter(PLACED);
  }

  /** Each placed exam with each of its examiners. */
  static BiConstraintStream<Exam, String> placedWithExaminer(ConstraintFactory factory) {
    return placed(factory).expand(EXAMINERS).flattenLast(SELF);
  }

  /**
   * Placed exams that break a wish of the given kind, once per sitting and wish (rules E8, E11):
   * the sitting, the wish and the exam of the sitting with the lowest id.
   */
  static TriConstraintStream<String, TeacherPreference, Exam> brokenWishes(
      ConstraintFactory factory, PreferenceKind kind) {
    return placedWithExaminer(factory)
        .join(
            TeacherPreference.class,
            Joiners.equal((exam, teacher) -> teacher, TeacherPreference::teacher),
            Joiners.filtering((exam, teacher, wish) -> wish.kind() == kind && wish.overlaps(exam)))
        .groupBy(
            (exam, teacher, wish) -> exam.getSitting(),
            (exam, teacher, wish) -> wish,
            ConstraintCollectors.min(
                (Exam exam, String teacher, TeacherPreference wish) -> exam, BY_ID));
  }

  /**
   * Placed exams at a time at which one of their examiners teaches, once per sitting and class
   * (rule E18): the sitting, the class and the exam of the sitting with the lowest id.
   */
  static TriConstraintStream<String, WeeklyClass, Exam> classesOfExaminers(
      ConstraintFactory factory) {
    return placed(factory)
        .join(
            factory.forEach(WeeklyClass.class).filter(weekly -> !weekly.examiners().isEmpty()),
            Joiners.equal(exam -> exam.assignedSlot().date(), WeeklyClass::date),
            Joiners.filtering((exam, weekly) ->
                weekly.overlapMinutes(exam) > 0 && weekly.isTaughtByExaminerOf(exam)))
        .groupBy(
            (exam, weekly) -> exam.getSitting(),
            (exam, weekly) -> weekly,
            ConstraintCollectors.min((Exam exam, WeeklyClass weekly) -> exam, BY_ID));
  }

  /**
   * Pairs of placed exams of different sittings with a student in common (rules E2, E3, E13). Both
   * exams of a pair are placed. Who shares students never changes during a run, so the pairs are
   * found once at its start; looking for them after every move took most of the time (#902).
   */
  static BiConstraintStream<Exam, Exam> groupPairs(ConstraintFactory factory) {
    return factory
        .precompute(facts -> facts.forEachUnfilteredUniquePair(Exam.class, SHARE_STUDENTS))
        .filter(BOTH_PLACED);
  }

  /** {@link #groupPairs} with the session, for the minimum gap. */
  static TriConstraintStream<Exam, Exam, ExamSession> groupPairsInSession(
      ConstraintFactory factory) {
    return groupPairs(factory).join(ExamSession.class);
  }
}
