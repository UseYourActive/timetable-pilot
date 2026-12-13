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
 */
public record ViolationSummary(
    Rule rule, boolean hard, int matches, String score, List<String> examples) {

  public ViolationSummary {
    examples = List.copyOf(examples);
  }
}
