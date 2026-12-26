package bg.tuvarna.timetable.planning.entity;

import java.util.List;

/**
 * How one rule changed with a move.
 *
 * @param rule the rule
 * @param hard whether it is a hard rule
 * @param matchesBefore violations before the move
 * @param matches violations after it
 * @param scoreBefore its score before, such as "-2hard"
 * @param score its score after
 * @param worse the move made it worse
 * @param examples violations after the move, at most a few
 */
public record RuleChange(
    Rule rule,
    boolean hard,
    int matchesBefore,
    int matches,
    String scoreBefore,
    String score,
    boolean worse,
    List<String> examples) {

  public RuleChange {
    examples = List.copyOf(examples);
  }
}
