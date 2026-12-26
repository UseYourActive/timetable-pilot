package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.ExportFile;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.util.Optional;
import java.util.UUID;

/**
 * The files the export service stored (ADR 0009). The server reads them; the export service owns
 * the writing, {@link #save} is here so both use one mapping of the table.
 */
@ApplicationScoped
public class ExportFileStore {

  private final ExportFileRepository files;

  public ExportFileStore(ExportFileRepository files) {
    this.files = files;
  }

  /** The stored file of a timetable in a format, if an exporter wrote one. */
  @Transactional
  public Optional<ExportFile> find(UUID timetableId, String format) {
    return files
        .find("timetableId = ?1 and format = ?2", timetableId, format)
        .firstResultOptional()
        .map(ExportFileRow::toFile);
  }

  /** Stores a file, replacing an earlier one of the same timetable and format. */
  @Transactional
  public void save(ExportFile file) {
    files.delete("timetableId = ?1 and format = ?2", file.timetableId(), file.format());
    files.flush();
    files.persist(new ExportFileRow(UUID.randomUUID(), file));
  }

  /** Removes every stored file of a timetable; returns how many there were. */
  @Transactional
  public long delete(UUID timetableId) {
    return files.delete("timetableId", timetableId);
  }
}
