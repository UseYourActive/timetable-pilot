package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.analysis.ConstraintAnalysis;
import ai.timefold.solver.core.api.score.analysis.MatchAnalysis;
import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.ConstraintJustification;
import ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import java.time.DayOfWeek;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;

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

  private static Optional<ViolationSummary> summary(ConstraintAnalysis<HardSoftScore> constraint) {
    return Rule.byId(constraint.constraintRef().constraintName())
        .map(rule -> {
          List<MatchAnalysis<HardSoftScore>> matches =
              constraint.matches() == null ? List.of() : constraint.matches();
          List<String> examples =
              matches.stream()
                  .sorted()
                  .limit(MAX_EXAMPLES)
                  .map(match -> describe(match.justification()))
                  .toList();
          return new ViolationSummary(
              rule,
              constraint.score().hardScore() != 0,
              constraint.matchCount(),
              constraint.score().toShortString(),
              examples);
        });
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
