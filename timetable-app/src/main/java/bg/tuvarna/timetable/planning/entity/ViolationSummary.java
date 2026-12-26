package bg.tuvarna.timetable.planning.entity;

import java.util.List;

/**
 * The score impact of one constraint, for explaining a timetable.
 *
 * @param rule the constraint
 * @param hard true for hard constraints
 * @param matches how many times it is broken
 * @param score its total score impact
 * @param examples readable descriptions of the first matches
 * @param causes why the data makes some matches unavoidable, such as a teacher with more part-time
 *     sessions than free blocks (R9); empty when nothing is known
 */
public record ViolationSummary(
    Rule rule,
    boolean hard,
    int matches,
    String score,
    List<String> examples,
    List<String> causes) {

  public ViolationSummary {
    examples = List.copyOf(examples);
    causes = List.copyOf(causes);
  }

  /** A summary without known causes. */
  public ViolationSummary(
      Rule rule, boolean hard, int matches, String score, List<String> examples) {
    this(rule, hard, matches, score, examples, List.of());
  }

  /** The same summary with the given causes. */
  public ViolationSummary withCauses(List<String> found) {
    return new ViolationSummary(rule, hard, matches, score, examples, found);
  }
}
