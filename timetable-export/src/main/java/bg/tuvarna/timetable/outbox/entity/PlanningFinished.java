package bg.tuvarna.timetable.outbox.entity;

import java.util.UUID;

/**
 * CDI event fired by the export service when it claims a {@code planning-finished} event from the
 * outbox (ADR 0009). Every exporter reacts to it.
 *
 * @param eventId id of the outbox event
 * @param timetableId the run that finished
 */
public record PlanningFinished(UUID eventId, UUID timetableId) {

  /** The {@code event_type} of the outbox rows this service handles. */
  public static final String TYPE = "planning-finished";
}
