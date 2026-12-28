package bg.tuvarna.timetable.exams.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * An outbox event about an exam schedule (ADR 0009): a row of {@code outbox_event} with {@code
 * exam_schedule_id} set and {@code timetable_id} empty. Schema owned by Flyway.
 */
@Entity
@Table(name = "outbox_event")
class ExamEventRow {

  /** A schedule finished with a solution; exam exporters can react to it. */
  static final String EXAM_PLANNING_FINISHED = "exam-planning-finished";

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "event_type", length = 50, nullable = false)
  String type;

  @Column(name = "exam_schedule_id")
  UUID examScheduleId;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  @Column(name = "state", length = 20, nullable = false)
  String state;

  @Column(name = "handled_at")
  @Nullable OffsetDateTime handledAt;

  @Column(name = "request_id", length = 64)
  @Nullable String requestId;

  /** For Hibernate. */
  protected ExamEventRow() {}

  /** A new, pending event. */
  ExamEventRow(
      UUID id,
      String type,
      UUID examScheduleId,
      OffsetDateTime createdAt,
      @Nullable String requestId) {
    this.id = id;
    this.type = type;
    this.examScheduleId = examScheduleId;
    this.createdAt = createdAt;
    this.state = "PENDING";
    this.requestId = requestId;
  }
}
