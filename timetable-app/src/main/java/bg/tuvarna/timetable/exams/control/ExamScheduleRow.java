package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import org.jspecify.annotations.Nullable;

/**
 * One row of {@code exam_schedule}: an exam solver run and, once finished, its placements as JSONB
 * (ADR 0003). Schema owned by Flyway.
 */
@Entity
@Table(name = "exam_schedule")
class ExamScheduleRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "session_id", nullable = false)
  UUID sessionId;

  @Column(name = "status", length = 20, nullable = false)
  String status;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  @Column(name = "finished_at")
  @Nullable OffsetDateTime finishedAt;

  @Column(name = "time_limit_seconds", nullable = false)
  int timeLimitSeconds;

  @Column(name = "exam_count", nullable = false)
  int examCount;

  @Column(name = "unassigned", nullable = false)
  int unassigned;

  @Column(name = "score", length = 100)
  @Nullable String score;

  @Column(name = "error", columnDefinition = "text")
  @Nullable String error;

  @JdbcTypeCode(SqlTypes.JSON)
  @Column(name = "solution")
  @Nullable String solution;

  @Column(name = "publication", length = 20)
  @Nullable String publication;

  @Column(name = "published_at")
  @Nullable OffsetDateTime publishedAt;

  @Column(name = "published_by", length = 100)
  @Nullable String publishedBy;

  @Column(name = "cancelled_at")
  @Nullable OffsetDateTime cancelledAt;

  @Column(name = "cancelled_by", length = 100)
  @Nullable String cancelledBy;

  /** For Hibernate. */
  protected ExamScheduleRow() {}

  /** A new run, as it starts. */
  ExamScheduleRow(ExamRun run) {
    this.id = run.id();
    this.sessionId = run.sessionId();
    this.status = run.status().name();
    this.createdAt = run.createdAt();
    this.finishedAt = run.finishedAt();
    this.timeLimitSeconds = run.timeLimitSeconds();
    this.examCount = run.examCount();
    this.unassigned = run.unassigned();
    this.score = run.score();
    this.error = run.error();
    setPublication(run.publication());
  }

  /** Stores a publication state, or clears it. */
  void setPublication(@Nullable PublicationState state) {
    this.publication = state == null ? null : state.state().name();
    this.publishedAt = state == null ? null : state.publishedAt();
    this.publishedBy = state == null ? null : state.publishedBy();
    this.cancelledAt = state == null ? null : state.cancelledAt();
    this.cancelledBy = state == null ? null : state.cancelledBy();
  }

  /** The domain record of this row. */
  ExamRun toRun() {
    String stored = publication;
    PublicationState state =
        stored == null
            ? null
            : new PublicationState(
                Publication.valueOf(stored), publishedAt, publishedBy, cancelledAt, cancelledBy);
    return new ExamRun(
        id,
        sessionId,
        RunStatus.valueOf(status),
        createdAt,
        finishedAt,
        timeLimitSeconds,
        examCount,
        unassigned,
        score,
        error,
        state);
  }
}
