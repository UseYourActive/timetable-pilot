package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.OutboxEvent;
import bg.tuvarna.timetable.requests.entity.TraceParent;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** One row of {@code outbox_event} (ADR 0009). Schema owned by Flyway. */
@Entity
@Table(name = "outbox_event")
class OutboxEventRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "event_type", length = 50, nullable = false)
  String type;

  @Column(name = "timetable_id", nullable = false)
  UUID timetableId;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  @Column(name = "state", length = 20, nullable = false)
  String state;

  @Column(name = "handled_at")
  @Nullable OffsetDateTime handledAt;

  @Column(name = "request_id", length = 64)
  @Nullable String requestId;

  /** The trace of the run or move (ticket #315), continued by the export; null with tracing off. */
  @Column(name = "trace_parent", length = TraceParent.MAX_LENGTH)
  @Nullable String traceParent;

  /** How often the export service has tried the event (ticket #541). */
  @Column(name = "tries", nullable = false)
  int tries;

  /** When the next try is due; null before the first try and when none follows. */
  @Column(name = "next_try_at")
  @Nullable OffsetDateTime nextTryAt;

  /** For Hibernate. */
  protected OutboxEventRow() {}

  /** A new, pending event under the request number of the run or move it announces (#314). */
  OutboxEventRow(
      UUID id,
      String type,
      UUID timetableId,
      OffsetDateTime createdAt,
      @Nullable String requestId) {
    this.id = id;
    this.type = type;
    this.timetableId = timetableId;
    this.createdAt = createdAt;
    this.state = OutboxEvent.State.PENDING.name();
    this.requestId = requestId;
    this.traceParent = TraceParent.current();
  }

  OutboxEvent toEvent() {
    return new OutboxEvent(
        id, type, timetableId, createdAt, OutboxEvent.State.valueOf(state), handledAt, requestId);
  }
}
