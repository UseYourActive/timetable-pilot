package bg.tuvarna.timetable.exams.entity;

import java.util.List;

/**
 * How one exam rule changed with a move.
 *
 * @param rule the rule
 * @param hard whether it is a hard rule
 * @param matchesBefore matches before the move
 * @param matches matches after it
 * @param scoreBefore its score before, such as "-2hard"
 * @param score its score after
 * @param worse the move made it worse
 * @param reward the matches are wishes that are met (E12), so fewer matches are worse
 * @param examples matches after the move, at most a few
 */
public record ExamRuleChange(
    ExamRule rule,
    boolean hard,
    int matchesBefore,
    int matches,
    String scoreBefore,
    String score,
    boolean worse,
    boolean reward,
    List<String> examples) {

  public ExamRuleChange {
    examples = List.copyOf(examples);
  }
}
