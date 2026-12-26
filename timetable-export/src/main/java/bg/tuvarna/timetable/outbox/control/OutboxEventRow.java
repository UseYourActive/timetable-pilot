package bg.tuvarna.timetable.outbox.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One row of {@code outbox_event} (ADR 0009). The server's Flyway migrations own the schema; this
 * mapping only reads and marks the rows.
 */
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

  /** For Hibernate. */
  protected OutboxEventRow() {}
}
