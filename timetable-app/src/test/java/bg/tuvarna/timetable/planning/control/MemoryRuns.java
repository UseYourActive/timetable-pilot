package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Consumer;
import org.jspecify.annotations.Nullable;

/** Runs and solutions in memory, newest first; it checks an edit like the store on the database. */
final class MemoryRuns extends TimetableStore {
  final Map<UUID, TimetableRun> runs = new LinkedHashMap<>();
  final Map<UUID, String> solutions = new LinkedHashMap<>();
  Consumer<UUID> onFinish = id -> {};

  MemoryRuns() {
    super(null, null);
  }

  @Override
  public synchronized void create(TimetableRun run) {
    runs.put(run.id(), run);
  }

  @Override
  public synchronized void finish(
      UUID id,
      RunStatus status,
      OffsetDateTime finishedAt,
      @Nullable String score,
      @Nullable String solutionJson,
      @Nullable String error,
      @Nullable Integer moved,
      int unassigned) {
    TimetableRun run = runs.get(id);
    if (run == null) {
      return;
    }
    runs.put(
        id,
        new TimetableRun(
            id,
            run.datasetId(),
            status,
            run.createdAt(),
            finishedAt,
            run.timeLimitSeconds(),
            run.lessonCount(),
            unassigned,
            score,
            error,
            run.publication(),
            run.version(),
            run.sourceTimetableId(),
            moved,
            run.replacedTimetableId()));
    if (solutionJson != null) {
      solutions.put(id, solutionJson);
    }
    onFinish.accept(id);
  }

  /** Nothing else writes here at the same time. */
  @Override
  public void lockDataset(UUID id) {}

  @Override
  public synchronized int failUnfinished(OffsetDateTime now, String reason) {
    List<UUID> solving = new ArrayList<>();
    runs.forEach((id, run) -> {
      if (run.status() == RunStatus.SOLVING) {
        solving.add(id);
      }
    });
    solving.forEach(id ->
        finish(id, RunStatus.FAILED, now, null, null, reason, null, runs.get(id).lessonCount()));
    return solving.size();
  }

  @Override
  public synchronized Optional<TimetableRun> find(UUID id) {
    return Optional.ofNullable(runs.get(id));
  }

  @Override
  public synchronized List<TimetableRun> list() {
    return List.copyOf(runs.values()).reversed();
  }

  @Override
  public synchronized Optional<String> solutionJson(UUID id) {
    return Optional.ofNullable(solutions.get(id));
  }

  @Override
  public Optional<Integer> saveEdit(
      UUID id, int expectedVersion, String score, String solutionJson, int unassigned) {
    return save(id, expectedVersion, score, solutionJson, unassigned);
  }

  @Override
  public Optional<Integer> savePins(
      UUID id, int expectedVersion, String score, String solutionJson, int unassigned) {
    return save(id, expectedVersion, score, solutionJson, unassigned);
  }

  private synchronized Optional<Integer> save(
      UUID id, int expectedVersion, String score, String solutionJson, int unassigned) {
    TimetableRun run = runs.get(id);
    if (run == null) {
      return Optional.empty();
    }
    PublicationState publication = run.publication();
    if (run.status() != RunStatus.SOLVED
        || publication == null
        || publication.state() != Publication.DRAFT) {
      throw EditConflictException.notADraft(
          run.status(), publication == null ? Publication.DRAFT : publication.state());
    }
    if (run.version() != expectedVersion) {
      throw EditConflictException.staleVersion(expectedVersion, run.version());
    }
    int version = expectedVersion + 1;
    runs.put(
        id,
        new TimetableRun(
            id,
            run.datasetId(),
            run.status(),
            run.createdAt(),
            run.finishedAt(),
            run.timeLimitSeconds(),
            run.lessonCount(),
            unassigned,
            score,
            run.error(),
            publication,
            version,
            run.sourceTimetableId(),
            run.moved(),
            run.replacedTimetableId()));
    solutions.put(id, solutionJson);
    return Optional.of(version);
  }
}
