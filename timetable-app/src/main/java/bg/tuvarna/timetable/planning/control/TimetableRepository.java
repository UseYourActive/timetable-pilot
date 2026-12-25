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
}
