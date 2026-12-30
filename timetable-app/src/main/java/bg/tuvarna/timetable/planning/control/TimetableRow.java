package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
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
 * One row of {@code timetable}: a solver run and, once finished, its assignments as JSONB (ADR
 * 0003). Schema owned by Flyway.
 */
@Entity
@Table(name = "timetable")
class TimetableRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "dataset_id", nullable = false)
  UUID datasetId;

  @Column(name = "status", length = 20, nullable = false)
  String status;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  @Column(name = "finished_at")
  @Nullable OffsetDateTime finishedAt;

  @Column(name = "time_limit_seconds", nullable = false)
  int timeLimitSeconds;

  @Column(name = "lesson_count", nullable = false)
  int lessonCount;

  /** Classes without a time or room. */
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

  /** Grows with every saved change by hand; checked by the store, not by JPA locking. */
  @Column(name = "version", nullable = false)
  int version;

  /** The timetable a re-solve started from (F2). */
  @Column(name = "source_timetable_id")
  @Nullable UUID sourceTimetableId;

  /** Classes a solved re-solve moved away from its source. */
  @Column(name = "moved_count")
  @Nullable Integer movedCount;

  /** The published timetable that publishing this one cancelled (#894). */
  @Column(name = "replaced_timetable_id")
  @Nullable UUID replacedTimetableId;

  /** For Hibernate. */
  protected TimetableRow() {}

  /** A new run, as it starts. */
  TimetableRow(TimetableRun run) {
    this.id = run.id();
    this.datasetId = run.datasetId();
    this.status = run.status().name();
    this.createdAt = run.createdAt();
    this.finishedAt = run.finishedAt();
    this.timeLimitSeconds = run.timeLimitSeconds();
    this.lessonCount = run.lessonCount();
    this.unassigned = run.unassigned();
    this.score = run.score();
    this.error = run.error();
    this.sourceTimetableId = run.sourceTimetableId();
    this.movedCount = run.moved();
    this.replacedTimetableId = run.replacedTimetableId();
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
  TimetableRun toRun() {
    return new TimetableListing(
            id,
            datasetId,
            status,
            createdAt,
            finishedAt,
            timeLimitSeconds,
            lessonCount,
            unassigned,
            score,
            error,
            publication,
            publishedAt,
            publishedBy,
            cancelledAt,
            cancelledBy,
            version,
            sourceTimetableId,
            movedCount,
            replacedTimetableId)
        .toRun();
  }
}
