package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/** Only these datasets exist: for tests that compare imports. */
final class Datasets extends DatasetService {
  private final Map<UUID, ImportResult> imports;

  Datasets(Map<UUID, ImportResult> imports) {
    super(null, null, null, null, null, null);
    this.imports = Map.copyOf(imports);
  }

  @Override
  public Optional<ImportResult> load(UUID wanted) {
    return Optional.ofNullable(imports.get(wanted));
  }
}
