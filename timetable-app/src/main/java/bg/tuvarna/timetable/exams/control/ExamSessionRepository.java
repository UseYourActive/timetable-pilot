package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.control.ExamStore.SessionListing;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

/** Reads and writes {@link ExamSessionRow}s; lists take only the settings from the document. */
@ApplicationScoped
class ExamSessionRepository implements PanacheRepositoryBase<ExamSessionRow, UUID> {

  private static final String LISTING =
      "select s.id, s.name, s.importedAt, s.examCount,"
          + " cast(function('jsonb_extract_path_text', s.input, 'session') as String)"
          + " from ExamSessionRow s";

  /** Every session without its exams, newest first. */
  List<SessionListing> listings() {
    return getEntityManager()
        .createQuery(LISTING + " order by s.importedAt desc", SessionListing.class)
        .getResultList();
  }

  /** The sessions with these ids, without their exams. */
  List<SessionListing> listings(Collection<UUID> ids) {
    return getEntityManager()
        .createQuery(LISTING + " where s.id in :ids", SessionListing.class)
        .setParameter("ids", ids)
        .getResultList();
  }
}
