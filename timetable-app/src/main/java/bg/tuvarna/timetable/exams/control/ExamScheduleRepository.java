package bg.tuvarna.timetable.exams.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

/** Reads and writes {@link ExamScheduleRow}s; lists and lookups never load the JSON columns. */
@ApplicationScoped
class ExamScheduleRepository implements PanacheRepositoryBase<ExamScheduleRow, UUID> {

  /** Every run without its solution, newest first. */
  List<ExamScheduleListing> listings() {
    return findAll(Sort.descending("createdAt")).project(ExamScheduleListing.class).list();
  }

  /** One run without its solution. */
  Optional<ExamScheduleListing> listing(UUID id) {
    return find("id", id).project(ExamScheduleListing.class).firstResultOptional();
  }

  /** Only the stored record of the weekly timetable of one run, when it has any. */
  Optional<String> weeklyTimetable(UUID id) {
    return getEntityManager()
        .createQuery(
            "select s.weeklyTimetable from ExamScheduleRow s where s.id = :id", String.class)
        .setParameter("id", id)
        .getResultList()
        .stream()
        .filter(Objects::nonNull)
        .findFirst();
  }

  /**
   * Locks the session of a run until the transaction ends, so two publishes of the same session run
   * one after the other (#537). Call it before the run is read, or the second one sees old states.
   */
  void lockSession(UUID id) {
    getEntityManager()
        .createNativeQuery(
            "select 1 from exam_session where id ="
                + " (select session_id from exam_schedule where id = ?1) for no key update",
            Integer.class)
        .setParameter(1, id)
        .getResultList();
  }
}
