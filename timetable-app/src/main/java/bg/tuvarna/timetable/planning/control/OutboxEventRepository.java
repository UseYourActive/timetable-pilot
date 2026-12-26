package bg.tuvarna.timetable.planning.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/** Reads and writes {@link OutboxEventRow}s. */
@ApplicationScoped
class OutboxEventRepository implements PanacheRepositoryBase<OutboxEventRow, UUID> {}
