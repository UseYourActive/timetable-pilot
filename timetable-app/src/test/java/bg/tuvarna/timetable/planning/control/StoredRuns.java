package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.datasets.control.DatasetStore;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.planning.entity.OutboxEvent;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** One stored run in every state, to see which of them a change of the dates announces (#543). */
@ApplicationScoped
public class StoredRuns {

  private final TimetableStore store;
  private final DatasetStore datasets;

  StoredRuns(TimetableStore store, DatasetStore datasets) {
    this.store = store;
    this.datasets = datasets;
  }

  /** The ids of the runs. */
  public record Runs(UUID published, UUID draft, UUID cancelled, UUID failed, UUID solving) {}

  /** Stores the five runs; each solved one has the event of its end. */
  public Runs create() {
    UUID published = ended(RunStatus.SOLVED);
    publication(published, Publication.Action.PUBLISH);
    UUID cancelled = ended(RunStatus.SOLVED);
    publication(cancelled, Publication.Action.PUBLISH);
    publication(cancelled, Publication.Action.CANCEL);
    return new Runs(
        published, ended(RunStatus.SOLVED), cancelled, ended(RunStatus.FAILED), started());
  }

  /** The number of {@code planning-finished} events of each run. */
  public Map<String, Long> events(Runs runs) {
    return counts(
        count(runs.published()),
        count(runs.draft()),
        count(runs.cancelled()),
        count(runs.failed()),
        count(runs.solving()));
  }

  /** What {@link #events} answers when the runs have these numbers of events. */
  public static Map<String, Long> counts(
      long published, long draft, long cancelled, long failed, long solving) {
    return Map.of(
        "published", published,
        "draft", draft,
        "cancelled", cancelled,
        "failed", failed,
        "solving", solving);
  }

  private long count(UUID id) {
    return store.events(id).stream()
        .filter(event -> event.type().equals(OutboxEvent.PLANNING_FINISHED))
        .count();
  }

  private void publication(UUID id, Publication.Action action) {
    store.transition(id, action, Publication.UNKNOWN_USER, OffsetDateTime.now(ZoneOffset.UTC));
  }

  private UUID ended(RunStatus status) {
    UUID id = started();
    boolean solved = status == RunStatus.SOLVED;
    store.finish(
        id,
        status,
        OffsetDateTime.now(ZoneOffset.UTC),
        solved ? "0hard/0soft" : null,
        solved ? "[]" : null,
        solved ? null : "boom");
    return id;
  }

  private UUID started() {
    OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
    DatasetInfo dataset =
        new DatasetInfo(
            UUID.randomUUID(), "runs", now, new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0), List.of());
    datasets.save(dataset, "{\"teachers\":[]}");
    UUID id = UUID.randomUUID();
    store.create(
        new TimetableRun(id, dataset.id(), RunStatus.SOLVING, now, null, 60, 2, 2, null, null));
    return id;
  }
}
