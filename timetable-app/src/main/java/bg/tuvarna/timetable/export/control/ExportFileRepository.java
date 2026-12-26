package bg.tuvarna.timetable.export.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.UUID;

/** Reads and writes {@link ExportFileRow}s. */
@ApplicationScoped
class ExportFileRepository implements PanacheRepositoryBase<ExportFileRow, UUID> {}
