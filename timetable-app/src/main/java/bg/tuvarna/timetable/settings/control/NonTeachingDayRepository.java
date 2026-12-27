package bg.tuvarna.timetable.settings.control;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;

/** Reads and writes {@link NonTeachingDayRow}s. */
@ApplicationScoped
class NonTeachingDayRepository implements PanacheRepository<NonTeachingDayRow> {}
