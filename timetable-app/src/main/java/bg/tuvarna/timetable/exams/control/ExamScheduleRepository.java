package bg.tuvarna.timetable.exams.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/** Reads and writes {@link ExamScheduleRow}s. */
@ApplicationScoped
class ExamScheduleRepository implements PanacheRepositoryBase<ExamScheduleRow, UUID> {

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
