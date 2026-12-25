package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.RunStatus;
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

  @Column(name = "score", length = 100)
  @Nullable String score;

  @Column(name = "error", columnDefinition = "text")
  @Nullable String error;

  @JdbcTypeCode(SqlTypes.JSON)
  @Column(name = "solution")
  @Nullable String solution;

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
    this.score = run.score();
    this.error = run.error();
  }

  /** The domain record of this row; the unassigned count is only known while solving. */
  TimetableRun toRun() {
    return new TimetableRun(
        id,
        datasetId,
        RunStatus.valueOf(status),
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        0,
        score,
        error);
  }
}
