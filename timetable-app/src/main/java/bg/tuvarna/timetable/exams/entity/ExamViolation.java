package bg.tuvarna.timetable.exams.entity;

import java.util.List;

/**
 * The score impact of one exam rule, for explaining an exam schedule (F15).
 *
 * @param rule the rule
 * @param hard true for hard rules
 * @param matches how many times it is broken
 * @param score its total score impact
 * @param examples readable descriptions of the first matches
 */
public record ExamViolation(
    ExamRule rule, boolean hard, int matches, String score, List<String> examples) {

  public ExamViolation {
    examples = List.copyOf(examples);
  }
}
