package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.CalendarFile;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

/** Stores the calendar files of a run in {@code calendar_file}, replacing earlier ones. */
@ApplicationScoped
public class CalendarFileWriter {

  static final String DELETE = "delete from calendar_file where timetable_id = ?1";

  static final String INSERT =
      "insert into calendar_file (id, timetable_id, calendar_key, name, content, created_at)"
          + " values (?1, ?2, ?3, ?4, ?5, ?6)";

  private final EntityManager em;

  public CalendarFileWriter(EntityManager em) {
    this.em = em;
  }

  /** Replaces every calendar file of the run with the given ones. */
  @Transactional
  public void replace(UUID timetableId, List<CalendarFile> files) {
    em.createNativeQuery(DELETE).setParameter(1, timetableId).executeUpdate();
    OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
    for (CalendarFile file : files) {
      em.createNativeQuery(INSERT)
          .setParameter(1, UUID.randomUUID())
          .setParameter(2, timetableId)
          .setParameter(3, file.key())
          .setParameter(4, file.name())
          .setParameter(5, file.content())
          .setParameter(6, now)
          .executeUpdate();
    }
  }
}
