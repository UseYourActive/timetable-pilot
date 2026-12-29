package bg.tuvarna.timetable.outbox.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.hibernate.annotations.ColumnDefault;
import org.jspecify.annotations.Nullable;

/**
 * Test schema only: {@code outbox_event} as the server's migrations create it. The service reads
 * and marks it with native SQL; in prod the server's Flyway migrations own the schema.
 */
@Entity
@Table(name = "outbox_event")
class OutboxEventRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "event_type", length = 50, nullable = false)
  String type;

  @Column(name = "timetable_id")
  @Nullable UUID timetableId;

  @Column(name = "exam_schedule_id")
  @Nullable UUID examScheduleId;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  @Column(name = "state", length = 20, nullable = false)
  String state;

  @Column(name = "handled_at")
  @Nullable OffsetDateTime handledAt;

  @Column(name = "request_id", length = 64)
  @Nullable String requestId;

  @Column(name = "trace_parent", length = 55)
  @Nullable String traceParent;

  @Column(name = "tries", nullable = false)
  @ColumnDefault("0")
  int tries;

  @Column(name = "next_try_at")
  @Nullable OffsetDateTime nextTryAt;

  /** For Hibernate. */
  protected OutboxEventRow() {}
}
