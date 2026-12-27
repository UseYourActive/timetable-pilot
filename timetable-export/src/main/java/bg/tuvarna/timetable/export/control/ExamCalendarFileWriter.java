package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

/**
 * Stores the calendar files of an exam run in {@code exam_calendar_file}, replacing earlier ones.
 */
@ApplicationScoped
public class ExamCalendarFileWriter {

  static final String DELETE = "delete from exam_calendar_file where exam_schedule_id = ?1";

  static final String INSERT =
      "insert into exam_calendar_file"
          + " (id, exam_schedule_id, calendar_key, name, content, created_at)"
          + " values (?1, ?2, ?3, ?4, ?5, ?6)";

  private final EntityManager em;

  public ExamCalendarFileWriter(EntityManager em) {
    this.em = em;
  }

  /** Replaces every calendar file of the exam run with the given ones. */
  @Transactional
  public void replace(UUID examScheduleId, List<ExamCalendarFile> files) {
    em.createNativeQuery(DELETE).setParameter(1, examScheduleId).executeUpdate();
    OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
    for (ExamCalendarFile file : files) {
      em.createNativeQuery(INSERT)
          .setParameter(1, UUID.randomUUID())
          .setParameter(2, examScheduleId)
          .setParameter(3, file.key())
          .setParameter(4, file.name())
          .setParameter(5, file.content())
          .setParameter(6, now)
          .executeUpdate();
    }
  }
}
