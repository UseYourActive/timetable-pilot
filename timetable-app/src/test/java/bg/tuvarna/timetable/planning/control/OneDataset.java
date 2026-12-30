package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import java.util.Optional;
import java.util.UUID;

/** Only one dataset exists. */
final class OneDataset extends DatasetService {
  private final UUID id;
  private final ImportResult dataset;

  OneDataset(UUID id, ImportResult dataset) {
    super(null, null, null, null, null, null);
    this.id = id;
    this.dataset = dataset;
  }

  @Override
  public Optional<ImportResult> load(UUID wanted) {
    return id.equals(wanted) ? Optional.of(dataset) : Optional.empty();
  }
}
