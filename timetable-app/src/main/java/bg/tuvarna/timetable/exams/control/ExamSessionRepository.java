package bg.tuvarna.timetable.exams.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/** Reads and writes {@link ExamSessionRow}s. */
@ApplicationScoped
class ExamSessionRepository implements PanacheRepositoryBase<ExamSessionRow, UUID> {}
