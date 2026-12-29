package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.LessonCancellation;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.util.List;
import java.util.UUID;

/** The weekly classes that are not held on one date, one record per dataset, class and date. */
@ApplicationScoped
public class LessonCancellationStore {

  private final LessonCancellationRepository repository;

  public LessonCancellationStore(LessonCancellationRepository repository) {
    this.repository = repository;
  }

  /** The records of a dataset by date, then by first hour. */
  @Transactional
  public List<LessonCancellation> list(UUID datasetId) {
    return repository
        .list("datasetId", Sort.by("date", "startHour", "lessonId"), datasetId)
        .stream()
        .map(LessonCancellationRow::toCancellation)
        .toList();
  }

  /**
   * Stores a new record, or the changed hour of the record with its id. The database refuses a
   * second record for the same dataset, class and date.
   */
  @Transactional
  public void save(LessonCancellation cancellation) {
    repository
        .findByIdOptional(cancellation.id())
        .ifPresentOrElse(
            row -> row.startHour = cancellation.startHour(),
            () -> repository.persist(new LessonCancellationRow(cancellation)));
  }

  /** Deletes a record of the dataset; false when the dataset has no such record. */
  @Transactional
  public boolean delete(UUID datasetId, UUID id) {
    return repository.delete("id = ?1 and datasetId = ?2", id, datasetId) > 0;
  }
}
