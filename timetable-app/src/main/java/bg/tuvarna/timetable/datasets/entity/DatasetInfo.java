package bg.tuvarna.timetable.datasets.entity;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

/**
 * A stored import.
 *
 * @param id id
 * @param name display name
 * @param importedAt when it was imported
 * @param counts sizes
 * @param warnings data problems found while reading
 */
public record DatasetInfo(
    UUID id, String name, OffsetDateTime importedAt, ImportCounts counts, List<String> warnings) {

  public DatasetInfo {
    warnings = List.copyOf(warnings);
  }
}
