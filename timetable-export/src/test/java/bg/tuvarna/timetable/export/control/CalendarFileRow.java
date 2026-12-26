package bg.tuvarna.timetable.export.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * Test schema only: {@code calendar_file} as migration V11 of the server creates it. The service
 * writes it with native SQL; in prod the server's Flyway migrations own the schema.
 */
@Entity
@Table(
    name = "calendar_file",
    uniqueConstraints =
        @UniqueConstraint(
            name = "calendar_file_timetable_key_key",
            columnNames = {"timetable_id", "calendar_key"}))
class CalendarFileRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "timetable_id", nullable = false)
  UUID timetableId;

  @Column(name = "calendar_key", length = 100, nullable = false)
  String calendarKey;

  @Column(name = "name", length = 300, nullable = false)
  String name;

  @Column(name = "content", columnDefinition = "text", nullable = false)
  String content;

  @Column(name = "created_at", nullable = false)
  OffsetDateTime createdAt;

  /** For Hibernate. */
  protected CalendarFileRow() {}
}
