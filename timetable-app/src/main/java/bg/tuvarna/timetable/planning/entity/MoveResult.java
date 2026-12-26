package bg.tuvarna.timetable.planning.entity;

import java.util.List;

/**
 * What a move does to a timetable.
 *
 * @param scoreBefore the score before, such as "0hard/-120soft"
 * @param score the score after
 * @param feasible no hard rule broken and every class placed after the move
 * @param saved whether the move was stored (not for a preview)
 * @param version the version of the timetable now
 * @param changes rules whose score changed, worse ones first
 * @param violations every rule broken after the move, hard ones first
 */
public record MoveResult(
    String scoreBefore,
    String score,
    boolean feasible,
    boolean saved,
    int version,
    List<RuleChange> changes,
    List<ViolationSummary> violations) {

  public MoveResult {
    changes = List.copyOf(changes);
    violations = List.copyOf(violations);
  }
}
