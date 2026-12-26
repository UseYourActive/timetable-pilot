package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.analysis.ConstraintAnalysis;
import ai.timefold.solver.core.api.score.analysis.MatchAnalysis;
import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.RuleChange;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import java.time.DayOfWeek;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/** Turns a Timefold score analysis into readable violations, hard ones first. */
public final class ViolationExplainer {

  /** Examples listed per constraint. */
  static final int MAX_EXAMPLES = 5;

  private ViolationExplainer() {}

  public static List<ViolationSummary> explain(ScoreAnalysis<HardSoftScore> analysis) {
    return analysis.constraintAnalyses().stream()
        .filter(constraint -> !constraint.score().equals(HardSoftScore.ZERO))
        .flatMap(constraint -> summary(constraint).stream())
        .sorted(
            Comparator.comparing((ViolationSummary v) -> !v.hard())
                .thenComparing(ViolationSummary::matches, Comparator.reverseOrder()))
        .toList();
  }

  /**
   * The rules whose score or number of violations differs between two analyses of the same
   * timetable, such as before and after a class is moved; worse ones first, then hard ones.
   */
  public static List<RuleChange> changes(
      ScoreAnalysis<HardSoftScore> before, ScoreAnalysis<HardSoftScore> after) {
    Map<String, ConstraintAnalysis<HardSoftScore>> was = byName(before);
    Map<String, ConstraintAnalysis<HardSoftScore>> now = byName(after);
    TreeSet<String> names = new TreeSet<>(was.keySet());
    names.addAll(now.keySet());
    return names.stream()
        .flatMap(name -> change(name, was.get(name), now.get(name)).stream())
        .sorted(
            Comparator.comparing((RuleChange c) -> !c.worse())
                .thenComparing(c -> !c.hard())
                .thenComparing(RuleChange::rule))
        .toList();
  }

  private static Map<String, ConstraintAnalysis<HardSoftScore>> byName(
      ScoreAnalysis<HardSoftScore> analysis) {
    return analysis.constraintAnalyses().stream()
        .collect(
            Collectors.toMap(
                c -> c.constraintRef().constraintName(), Function.identity(), (a, b) -> a));
  }

  private static Optional<RuleChange> change(
      String name,
      @Nullable ConstraintAnalysis<HardSoftScore> before,
      @Nullable ConstraintAnalysis<HardSoftScore> after) {
    HardSoftScore was = before == null ? HardSoftScore.ZERO : before.score();
    HardSoftScore now = after == null ? HardSoftScore.ZERO : after.score();
    int matchesBefore = before == null ? 0 : before.matchCount();
    int matches = after == null ? 0 : after.matchCount();
    if (was.equals(now) && matchesBefore == matches) {
      return Optional.empty();
    }
    return Rule.byId(name)
        .map(rule ->
            new RuleChange(
                rule,
                was.hardScore() != 0 || now.hardScore() != 0,
                matchesBefore,
                matches,
                was.toShortString(),
                now.toShortString(),
                now.compareTo(was) < 0 || (now.equals(was) && matches > matchesBefore),
                after == null ? List.of() : examples(after)));
  }

  private static List<String> examples(ConstraintAnalysis<HardSoftScore> constraint) {
    List<MatchAnalysis<HardSoftScore>> matches =
        constraint.matches() == null ? List.of() : constraint.matches();
    return matches.stream()
        .sorted()
        .limit(MAX_EXAMPLES)
        .map(match -> describe(match.justification()))
        .toList();
  }

  private static Optional<ViolationSummary> summary(ConstraintAnalysis<HardSoftScore> constraint) {
    return Rule.byId(constraint.constraintRef().constraintName())
        .map(rule ->
            new ViolationSummary(
                rule,
                constraint.score().hardScore() != 0,
                constraint.matchCount(),
                constraint.score().toShortString(),
                examples(constraint)));
  }

  /** A readable description of the facts behind one match. */
  static String describe(ConstraintJustification justification) {
    if (justification instanceof DefaultConstraintJustification facts) {
      return facts.getFacts().stream()
          .map(ViolationExplainer::describeFact)
          .collect(Collectors.joining(" ↔ "));
    }
    return justification.toString();
  }

  static String describeFact(Object fact) {
    return switch (fact) {
      case Lesson lesson ->
          lesson
              + (lesson.isAssigned()
                  ? " – " + lesson.slot() + ", " + lesson.assignedRoom().id()
                  : "")
              + " ["
              + lesson.getGroups().stream()
                  .map(StudentGroup::toString)
                  .collect(Collectors.joining("; "))
              + "]";
      case DayOfWeek day -> TimeGrid.dayLabel(day);
      case Collection<?> collection ->
          collection.stream()
              .map(item ->
                  item instanceof Lesson lesson && lesson.isAssigned()
                      ? lesson.getType().label()
                          + " "
                          + lesson.getSpec().subject()
                          + " "
                          + TimeGrid.hour(lesson.getStartHour()).start()
                      : String.valueOf(item))
              .collect(Collectors.joining("; ", "[", "]"));
      default -> fact.toString();
    };
  }
}
