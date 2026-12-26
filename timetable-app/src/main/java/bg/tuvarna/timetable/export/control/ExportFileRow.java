package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.ExportFile;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;

/** One row of {@code export_file} (ADR 0009). Schema owned by Flyway. */
@Entity
@Table(name = "export_file")
class ExportFileRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "timetable_id", nullable = false)
  UUID timetableId;

  @Column(name = "format", length = 20, nullable = false)
  String format;

  @Column(name = "media_type", length = 100, nullable = false)
  String mediaType;

  @Column(name = "content", columnDefinition = "text", nullable = false)
  String content;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  /** For Hibernate. */
  protected ExportFileRow() {}

  ExportFileRow(UUID id, ExportFile file) {
    this.id = id;
    this.timetableId = file.timetableId();
    this.format = file.format();
    this.mediaType = file.mediaType();
    this.content = file.content();
    this.createdAt = file.createdAt();
  }

  ExportFile toFile() {
    return new ExportFile(timetableId, format, mediaType, content, createdAt);
  }
}
