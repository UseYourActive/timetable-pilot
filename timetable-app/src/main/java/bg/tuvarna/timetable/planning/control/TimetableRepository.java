package bg.tuvarna.timetable.planning.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

/** Reads and writes {@link TimetableRow}s. */
@ApplicationScoped
class TimetableRepository implements PanacheRepositoryBase<TimetableRow, UUID> {

  /** Only the stored assignments of one run, when it has any. */
  Optional<String> solution(UUID id) {
    return getEntityManager()
        .createQuery("select t.solution from TimetableRow t where t.id = :id", String.class)
        .setParameter("id", id)
        .getResultList()
        .stream()
        .filter(Objects::nonNull)
        .findFirst();
  }

  /**
   * Locks the dataset of a run until the transaction ends, so two publishes of the same dataset run
   * one after the other (#537). Call it before the run is read, or the second one sees old states.
   */
  void lockDataset(UUID id) {
    getEntityManager()
        .createNativeQuery(
            "select 1 from dataset where id = (select dataset_id from timetable where id = ?1)"
                + " for no key update",
            Integer.class)
        .setParameter(1, id)
        .getResultList();
  }
}
