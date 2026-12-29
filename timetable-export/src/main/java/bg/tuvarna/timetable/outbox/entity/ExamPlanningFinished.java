package bg.tuvarna.timetable.outbox.entity;

import java.util.UUID;

/**
 * CDI event fired by the export service when it claims an {@code exam-planning-finished} event from
 * the outbox (ADR 0009, ticket #258). The exam calendar exporter reacts to it.
 *
 * @param eventId id of the outbox event
 * @param examScheduleId the exam run that finished
 * @param failures where an exporter reports that it failed, so the event is tried again (#541)
 */
public record ExamPlanningFinished(UUID eventId, UUID examScheduleId, ExportFailures failures) {

  /** The {@code event_type} the server writes when an exam run is solved. */
  public static final String TYPE = "exam-planning-finished";
}
