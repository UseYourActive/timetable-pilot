package bg.tuvarna.timetable.planning.entity;

import org.jspecify.annotations.Nullable;

/**
 * Who may see a solved timetable (F2, F14): a draft for staff, published for everyone, or
 * cancelled (kept, but no longer shown). The only allowed steps are draft to published and
 * published to cancelled; a run that is solving or has failed has no publication state.
 */
public enum Publication {
  DRAFT,
  PUBLISHED,
  CANCELLED;

  /** A change of the publication state. */
  public enum Action {
    PUBLISH,
    CANCEL
  }

  /** The user recorded until login exists. */
  public static final String UNKNOWN_USER = "unknown";

  /**
   * The state after an action.
   *
   * @param from the current state, empty while solving or after a failure
   * @throws TransitionNotAllowedException when the action is not allowed from that state
   */
  public static Publication next(@Nullable Publication from, Action action) {
    if (from == DRAFT && action == Action.PUBLISH) {
      return PUBLISHED;
    }
    if (from == PUBLISHED && action == Action.CANCEL) {
      return CANCELLED;
    }
    throw new TransitionNotAllowedException(from, action);
  }
}
