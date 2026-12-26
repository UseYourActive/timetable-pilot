package bg.tuvarna.timetable.export.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Test schema only: {@code export_file} as migration V7 of the server creates it. The service
 * writes it with native SQL; in prod the server's Flyway migrations own the schema.
 */
@Entity
@Table(
    name = "export_file",
    uniqueConstraints =
        @UniqueConstraint(
            name = "export_file_timetable_format_key",
            columnNames = {"timetable_id", "format"}))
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
}
