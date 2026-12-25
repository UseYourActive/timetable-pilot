package bg.tuvarna.timetable.datasets.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Reads and writes {@link DatasetRow}s; lists never load the source document. */
@ApplicationScoped
class DatasetRepository implements PanacheRepositoryBase<DatasetRow, UUID> {

  /** Every dataset without its source, newest first. */
  List<DatasetListing> listings() {
    return findAll(Sort.descending("importedAt")).project(DatasetListing.class).list();
  }

  /** One dataset without its source. */
  Optional<DatasetListing> listing(UUID id) {
    return find("id", id).project(DatasetListing.class).firstResultOptional();
  }

  /** Only the source document of one dataset. */
  Optional<String> source(UUID id) {
    return getEntityManager()
        .createQuery("select d.source from DatasetRow d where d.id = :id", String.class)
        .setParameter("id", id)
        .getResultStream()
        .findFirst();
  }
}
