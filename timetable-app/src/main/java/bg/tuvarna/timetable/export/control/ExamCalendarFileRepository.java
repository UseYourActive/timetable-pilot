package bg.tuvarna.timetable.export.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/** Reads and writes {@link ExamCalendarFileRow}s. */
@ApplicationScoped
class ExamCalendarFileRepository implements PanacheRepositoryBase<ExamCalendarFileRow, UUID> {}
