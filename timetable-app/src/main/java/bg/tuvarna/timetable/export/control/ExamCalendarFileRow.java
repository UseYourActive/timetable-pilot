package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;

/** One row of {@code exam_calendar_file} (tickets #258, #259). Schema owned by Flyway (V15). */
@Entity
@Table(name = "exam_calendar_file")
class ExamCalendarFileRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "exam_schedule_id", nullable = false)
  UUID examScheduleId;

  @Column(name = "calendar_key", length = 100, nullable = false)
  String key;

  @Column(name = "name", length = 300, nullable = false)
  String name;

  @Column(name = "content", columnDefinition = "text", nullable = false)
  String content;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  /** For Hibernate. */
  protected ExamCalendarFileRow() {}

  ExamCalendarFileRow(UUID id, ExamCalendarFile file) {
    this.id = id;
    this.examScheduleId = file.examScheduleId();
    this.key = file.key();
    this.name = file.name();
    this.content = file.content();
    this.createdAt = file.createdAt();
  }

  ExamCalendarFile toFile() {
    return new ExamCalendarFile(examScheduleId, key, name, content, createdAt);
  }
}
