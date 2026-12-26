package bg.tuvarna.timetable.planning.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

/** Reads and writes {@link TeacherAvailabilityRow}s. */
@ApplicationScoped
class TeacherAvailabilityRepository
    implements PanacheRepositoryBase<TeacherAvailabilityRow, TeacherAvailabilityRow.Key> {}
