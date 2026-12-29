package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.score.analysis.ConstraintAnalysis;
import ai.timefold.solver.core.api.score.analysis.MatchAnalysis;
import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;

/** Turns the score analysis of an exam schedule into readable violations, hard ones first (F15). */
public final class ExamExplainer {

  /** Examples listed per rule. */
  static final int MAX_EXAMPLES = 5;

  private ExamExplainer() {}

  public static List<ExamViolation> explain(ScoreAnalysis<HardSoftScore> analysis) {
    return analysis.constraintAnalyses().stream()
        .filter(constraint -> constraint.score().compareTo(HardSoftScore.ZERO) < 0)
        .flatMap(constraint -> summary(constraint).stream())
        .sorted(
            Comparator.comparing((ExamViolation v) -> !v.hard())
                .thenComparing(ExamViolation::matches, Comparator.reverseOrder())
                .thenComparing(ExamViolation::rule))
        .toList();
  }

  private static Optional<ExamViolation> summary(ConstraintAnalysis<HardSoftScore> constraint) {
    return ExamRule.byId(constraint.constraintRef().constraintName())
        .map(rule -> {
          List<MatchAnalysis<HardSoftScore>> matches =
              constraint.matches() == null ? List.of() : constraint.matches();
          List<String> examples =
              matches.stream()
                  .map(match -> new Example(match.score(), describe(match.justification())))
                  .sorted(Comparator.comparing(Example::score).thenComparing(Example::text))
                  .limit(MAX_EXAMPLES)
                  .map(Example::text)
                  .toList();
          return new ExamViolation(
              rule,
              constraint.score().hardScore() != 0,
              constraint.matchCount(),
              constraint.score().toShortString(),
              examples);
        });
  }

  /**
   * One match as text. The worst come first and equal ones by text, so that every read of a stored
   * schedule names the same examples.
   */
  private record Example(HardSoftScore score, String text) {}

  /** A readable description of the facts behind one match. */
  static String describe(ConstraintJustification justification) {
    if (justification instanceof DefaultConstraintJustification facts) {
      return facts.getFacts().stream()
          .filter(fact -> !(fact instanceof ExamSession))
          .map(ExamExplainer::describeFact)
          .collect(Collectors.joining(" ↔ "));
    }
    return justification.toString();
  }

  static String describeFact(Object fact) {
    if (fact instanceof Exam exam) {
      return exam
          + (exam.getSlot() == null ? "" : " – " + exam.getSlot())
          + (exam.getRoom() == null ? "" : ", " + exam.getRoom().id())
          + (exam.getGroups().isEmpty()
              ? " [" + String.join(", ", exam.getExaminers()) + "]"
              : " ["
                  + exam.getGroups().stream()
                      .map(StudentGroup::toString)
                      .collect(Collectors.joining("; "))
                  + "]");
    }
    return String.valueOf(fact);
  }
}
