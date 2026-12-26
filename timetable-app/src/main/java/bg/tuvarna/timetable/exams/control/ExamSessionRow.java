package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.ExamSessionInfo;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** One row of {@code exam_session}: the imported document as-is (ADR 0003). Schema by Flyway. */
@Entity
@Table(name = "exam_session")
class ExamSessionRow {

  @Id
  @Column(name = "id")
  UUID id;

  @Column(name = "name", length = 200, nullable = false)
  String name;

  @Column(name = "imported_at", nullable = false)
  OffsetDateTime importedAt;

  @Column(name = "exam_count", nullable = false)
  int examCount;

  @JdbcTypeCode(SqlTypes.JSON)
  @Column(name = "input", nullable = false)
  String input;

  /** For Hibernate. */
  protected ExamSessionRow() {}

  ExamSessionRow(UUID id, String name, OffsetDateTime importedAt, int examCount, String input) {
    this.id = id;
    this.name = name;
    this.importedAt = importedAt;
    this.examCount = examCount;
    this.input = input;
  }

  ExamSessionInfo toInfo(ExamSessionInput parsed) {
    ExamSessionInput.Session session = parsed.session();
    return new ExamSessionInfo(
        id,
        name,
        importedAt,
        session.kind(),
        session.studyForm(),
        session.firstDay(),
        session.lastDay(),
        examCount);
  }
}
