package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.score.analysis.ConstraintAnalysis;
import ai.timefold.solver.core.api.score.analysis.MatchAnalysis;
import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamRuleChange;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * Turns the score analysis of an exam schedule into readable entries, one per rule: hard violations
 * first, met wishes last (F15).
 */
public final class ExamExplainer {

  /** Examples listed per rule. */
  static final int MAX_EXAMPLES = 5;

  private ExamExplainer() {}

  /**
   * Every rule that changes the score, so the entries add up to it: the violations and the reward
   * for preferred times that are met (E12).
   */
  public static List<ExamViolation> explain(ScoreAnalysis<HardSoftScore> analysis) {
    return analysis.constraintAnalyses().stream()
        .filter(constraint -> !constraint.score().isZero())
        .flatMap(constraint -> summary(constraint).stream())
        .sorted(
            Comparator.comparing(ExamViolation::reward)
                .thenComparing(v -> !v.hard())
                .thenComparing(ExamViolation::matches, Comparator.reverseOrder())
                .thenComparing(ExamViolation::rule))
        .toList();
  }

  /**
   * The rules whose score or number of matches differs between two analyses of the same schedule,
   * such as before and after an exam is moved; worse ones first, then hard ones. The matches of a
   * reward (E12) are wishes that are met, so fewer of them are worse.
   */
  public static List<ExamRuleChange> changes(
      ScoreAnalysis<HardSoftScore> before, ScoreAnalysis<HardSoftScore> after) {
    return Arrays.stream(ExamRule.values())
        .flatMap(rule -> change(rule, of(before, rule), of(after, rule)).stream())
        .sorted(
            Comparator.comparing((ExamRuleChange c) -> !c.worse())
                .thenComparing(c -> !c.hard())
                .thenComparing(ExamRuleChange::rule))
        .toList();
  }

  private static @Nullable ConstraintAnalysis<HardSoftScore> of(
      ScoreAnalysis<HardSoftScore> analysis, ExamRule rule) {
    return analysis.constraintAnalyses().stream()
        .filter(constraint -> constraint.constraintRef().constraintName().equals(rule.id()))
        .findFirst()
        .orElse(null);
  }

  private static Optional<ExamRuleChange> change(
      ExamRule rule,
      @Nullable ConstraintAnalysis<HardSoftScore> before,
      @Nullable ConstraintAnalysis<HardSoftScore> after) {
    HardSoftScore was = before == null ? HardSoftScore.ZERO : before.score();
    HardSoftScore now = after == null ? HardSoftScore.ZERO : after.score();
    int matchesBefore = before == null ? 0 : before.matchCount();
    int matches = after == null ? 0 : after.matchCount();
    if (was.equals(now) && matchesBefore == matches) {
      return Optional.empty();
    }
    boolean worseCount = rule.isReward() ? matches < matchesBefore : matches > matchesBefore;
    return Optional.of(
        new ExamRuleChange(
            rule,
            was.hardScore() != 0 || now.hardScore() != 0,
            matchesBefore,
            matches,
            was.toShortString(),
            now.toShortString(),
            now.compareTo(was) < 0 || (now.equals(was) && worseCount),
            rule.isReward(),
            after == null ? List.of() : examples(after)));
  }

  private static Optional<ExamViolation> summary(ConstraintAnalysis<HardSoftScore> constraint) {
    return ExamRule.byId(constraint.constraintRef().constraintName())
        .map(rule ->
            new ExamViolation(
                rule,
                constraint.score().hardScore() != 0,
                constraint.matchCount(),
                constraint.score().toShortString(),
                examples(constraint)));
  }

  private static List<String> examples(ConstraintAnalysis<HardSoftScore> constraint) {
    List<MatchAnalysis<HardSoftScore>> matches =
        constraint.matches() == null ? List.of() : constraint.matches();
    return matches.stream()
        .map(match -> new Example(match.score(), describe(match.justification())))
        .sorted(Comparator.comparing(Example::score).thenComparing(Example::text))
        .limit(MAX_EXAMPLES)
        .map(Example::text)
        .toList();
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
