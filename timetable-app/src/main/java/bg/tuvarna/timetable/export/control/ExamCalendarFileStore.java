package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * The exam calendar files the export service stored (tickets #258, #259). The server reads them;
 * {@link #save} is here so tests share one mapping of the table, as in {@link CalendarFileStore}.
 */
@ApplicationScoped
public class ExamCalendarFileStore {

  /** The newest published exam schedule that has the calendar wins; ties by the newer file. */
  static final String PUBLISHED =
      "select c.id from exam_calendar_file c join exam_schedule s on s.id = c.exam_schedule_id"
          + " where c.calendar_key = ?1 and s.publication = 'PUBLISHED'"
          + " order by s.published_at desc nulls last, c.created_at desc limit 1";

  /** Groups first, then examiners, each by name; the key keeps equal names in a stable order. */
  static final Comparator<ExamCalendarFile> ORDER =
      Comparator.comparing((ExamCalendarFile f) -> !f.isGroup())
          .thenComparing(ExamCalendarFile::name)
          .thenComparing(ExamCalendarFile::key);

  private final ExamCalendarFileRepository files;
  private final EntityManager em;

  public ExamCalendarFileStore(ExamCalendarFileRepository files, EntityManager em) {
    this.files = files;
    this.em = em;
  }

  /** The calendars of an exam run: groups first, then examiners, each by name. */
  @Transactional
  public List<ExamCalendarFile> list(UUID examScheduleId) {
    return sorted(
        files.list("examScheduleId", examScheduleId).stream()
            .map(ExamCalendarFileRow::toFile)
            .toList());
  }

  /** The files in the order of {@link #list}. */
  static List<ExamCalendarFile> sorted(List<ExamCalendarFile> files) {
    return files.stream().sorted(ORDER).toList();
  }

  /** The file of a calendar in the newest published exam schedule that has it. */
  @Transactional
  public Optional<ExamCalendarFile> published(String key) {
    List<?> ids = em.createNativeQuery(PUBLISHED, UUID.class).setParameter(1, key).getResultList();
    return ids.isEmpty()
        ? Optional.empty()
        : Optional.ofNullable(files.findById((UUID) ids.get(0)))
            .map(ExamCalendarFileRow::toFile);
  }

  /** Stores a file, replacing an earlier one of the same run and key. */
  @Transactional
  public void save(ExamCalendarFile file) {
    files.delete("examScheduleId = ?1 and key = ?2", file.examScheduleId(), file.key());
    files.flush();
    files.persist(new ExamCalendarFileRow(UUID.randomUUID(), file));
  }
}
