package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.LessonCancellation;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * One row of {@code lesson_cancellation}: a weekly class that is not held on one date. Schema owned
 * by Flyway.
 */
@Entity
@Table(name = "lesson_cancellation")
class LessonCancellationRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "dataset_id", nullable = false)
  UUID datasetId;

  @Column(name = "lesson_id", nullable = false)
  String lessonId;

  @Column(name = "cancelled_date", nullable = false)
  LocalDate date;

  @Column(name = "start_hour", nullable = false)
  int startHour;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  @Column(name = "created_by", length = 100, nullable = false)
  String createdBy;

  /** For Hibernate. */
  protected LessonCancellationRow() {}

  LessonCancellationRow(LessonCancellation stored) {
    this.id = stored.id();
    this.datasetId = stored.datasetId();
    this.lessonId = stored.lessonId();
    this.date = stored.date();
    this.startHour = stored.startHour();
    this.createdAt = stored.createdAt();
    this.createdBy = stored.createdBy();
  }

  LessonCancellation toCancellation() {
    return new LessonCancellation(id, datasetId, lessonId, date, startHour, createdAt, createdBy);
  }
}
