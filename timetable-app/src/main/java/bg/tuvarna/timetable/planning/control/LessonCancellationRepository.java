package bg.tuvarna.timetable.planning.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/** Reads and writes {@link LessonCancellationRow}s. */
@ApplicationScoped
class LessonCancellationRepository implements PanacheRepositoryBase<LessonCancellationRow, UUID> {}
