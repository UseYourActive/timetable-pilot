package bg.tuvarna.timetable.datasets.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * One row of {@code dataset}: an imported export kept as-is (ADR 0003). Schema owned by Flyway.
 * {@code source} and {@code summary} are JSONB, mapped as text so the document is written and read
 * back without being parsed.
 */
@Entity
@Table(name = "dataset")
class DatasetRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "name", length = 200, nullable = false)
  String name;

  @Column(name = "imported_at", nullable = false)
  OffsetDateTime importedAt;

  @JdbcTypeCode(SqlTypes.JSON)
  @Column(name = "source", nullable = false)
  String source;

  @JdbcTypeCode(SqlTypes.JSON)
  @Column(name = "summary", nullable = false)
  String summary;

  /** For Hibernate. */
  protected DatasetRow() {}

  DatasetRow(UUID id, String name, OffsetDateTime importedAt, String source, String summary) {
    this.id = id;
    this.name = name;
    this.importedAt = importedAt;
    this.source = source;
    this.summary = summary;
  }
}
