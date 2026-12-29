package bg.tuvarna.timetable.planning.entity;

import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * An event in the outbox (ADR 0009), written in the same transaction as the result it announces.
 *
 * @param id unique id of the event
 * @param type what happened, for example {@link #PLANNING_FINISHED}
 * @param timetableId the run the event is about
 * @param createdAt when the event was written
 * @param state whether a reader has handled it
 * @param handledAt when it was handled, null while pending
 * @param requestId the number of the request that planned, moved or changed the dates (ticket
 *     #314), null when none
 */
public record OutboxEvent(
    UUID id,
    String type,
    UUID timetableId,
    OffsetDateTime createdAt,
    State state,
    @Nullable OffsetDateTime handledAt,
    @Nullable String requestId) {

  /**
   * The files of a run have to be written: it has a new solution, from the solver or a move by
   * hand, or the dates of the term or the academic calendar changed. Exporters react to it.
   */
  public static final String PLANNING_FINISHED = "planning-finished";

  /** Handling state of an event. */
  public enum State {
    /** Written, not yet handled by a reader. */
    PENDING,
    /** A reader has handled it. */
    HANDLED,
    /** Every allowed try of the reader failed; it is not tried again (ticket #541). */
    GIVEN_UP
  }
}
