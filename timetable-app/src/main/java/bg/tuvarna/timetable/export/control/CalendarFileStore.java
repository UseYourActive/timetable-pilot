package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.CalendarFile;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * The calendar files the export service stored (ticket #40). The server reads them; {@link #save}
 * is here so tests and the export service share one mapping of the table.
 */
@ApplicationScoped
public class CalendarFileStore {

  /** The newest published run that has the calendar wins; ties by the newer file. */
  static final String PUBLISHED =
      "select c.id from calendar_file c join timetable t on t.id = c.timetable_id"
          + " where c.calendar_key = ?1 and t.publication = 'PUBLISHED'"
          + " order by t.published_at desc nulls last, c.created_at desc limit 1";

  private final CalendarFileRepository files;
  private final EntityManager em;

  public CalendarFileStore(CalendarFileRepository files, EntityManager em) {
    this.files = files;
    this.em = em;
  }

  /** The calendars of a run: groups first, then teachers, each by name. */
  @Transactional
  public List<CalendarFile> list(UUID timetableId) {
    return files.list("timetableId", timetableId).stream()
        .map(CalendarFileRow::toFile)
        .sorted(
            Comparator.comparing((CalendarFile f) -> !f.isGroup())
                .thenComparing(CalendarFile::name)
                .thenComparing(CalendarFile::key))
        .toList();
  }

  /** The file of a calendar in the newest published run that has it. */
  @Transactional
  public Optional<CalendarFile> published(String key) {
    List<?> ids = em.createNativeQuery(PUBLISHED, UUID.class).setParameter(1, key).getResultList();
    return ids.isEmpty()
        ? Optional.empty()
        : Optional.ofNullable(files.findById((UUID) ids.get(0))).map(CalendarFileRow::toFile);
  }

  /** Stores a file, replacing an earlier one of the same run and key. */
  @Transactional
  public void save(CalendarFile file) {
    files.delete("timetableId = ?1 and key = ?2", file.timetableId(), file.key());
    files.flush();
    files.persist(new CalendarFileRow(UUID.randomUUID(), file));
  }
}
