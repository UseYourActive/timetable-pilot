package bg.tuvarna.timetable.exams.entity;

import java.util.List;

/**
 * What a move does to an exam schedule.
 *
 * @param scoreBefore the score before, such as "0hard/-12soft"
 * @param score the score after
 * @param feasible no hard rule broken and every exam placed after the move
 * @param saved whether the move was stored (not for a preview)
 * @param version the version of the exam schedule now
 * @param changes rules whose score or number of matches changed, worse ones first
 * @param violations every rule broken after the move, hard ones first
 */
public record ExamMoveResult(
    String scoreBefore,
    String score,
    boolean feasible,
    boolean saved,
    int version,
    List<ExamRuleChange> changes,
    List<ExamViolation> violations) {

  public ExamMoveResult {
    changes = List.copyOf(changes);
    violations = List.copyOf(violations);
  }
}
