package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

/** Reads and writes {@link TimetableRow}s; lists and lookups never load the solution. */
@ApplicationScoped
class TimetableRepository implements PanacheRepositoryBase<TimetableRow, UUID> {

  /** Every run without its solution, newest first. */
  List<TimetableListing> listings() {
    return findAll(Sort.descending("createdAt")).project(TimetableListing.class).list();
  }

  /** One run without its solution. */
  Optional<TimetableListing> listing(UUID id) {
    return find("id", id).project(TimetableListing.class).firstResultOptional();
  }

  /** The solved runs in one of the publication states, without loading them. */
  List<UUID> solvedIn(List<Publication> states) {
    return getEntityManager()
        .createQuery(
            "select t.id from TimetableRow t where t.status = :solved and t.publication in :states",
            UUID.class)
        .setParameter("solved", RunStatus.SOLVED.name())
        .setParameter("states", states.stream().map(Publication::name).toList())
        .getResultList();
  }

  /** The same runs of one dataset only. */
  List<UUID> solvedIn(UUID datasetId, List<Publication> states) {
    return getEntityManager()
        .createQuery(
            "select t.id from TimetableRow t where t.datasetId = :dataset and t.status = :solved"
                + " and t.publication in :states",
            UUID.class)
        .setParameter("dataset", datasetId)
        .setParameter("solved", RunStatus.SOLVED.name())
        .setParameter("states", states.stream().map(Publication::name).toList())
        .getResultList();
  }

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
