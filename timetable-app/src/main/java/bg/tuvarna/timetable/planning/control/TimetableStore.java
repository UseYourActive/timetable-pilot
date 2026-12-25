package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.OutboxEvent;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import io.quarkus.panache.common.Parameters;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Solver runs and their stored solutions. */
@ApplicationScoped
public class TimetableStore {

  private final TimetableRepository timetables;
  private final OutboxEventRepository events;

  public TimetableStore(TimetableRepository timetables, OutboxEventRepository events) {
    this.timetables = timetables;
    this.events = events;
  }

  @Transactional
  public void create(TimetableRun run) {
    timetables.persist(new TimetableRow(run));
  }

  /**
   * Records the end of a run. A solved run also writes one {@code planning-finished} event to the
   * outbox in the same transaction (ADR 0009), so either both are stored or neither.
   */
  @Transactional
  public void finish(
      UUID id,
      RunStatus status,
      OffsetDateTime finishedAt,
      @Nullable String score,
      @Nullable String solutionJson,
      @Nullable String error) {
    timetables
        .findByIdOptional(id)
        .ifPresent(row -> {
          row.status = status.name();
          row.finishedAt = finishedAt;
          row.score = score;
          row.solution = solutionJson;
          row.error = error;
          if (status == RunStatus.SOLVED) {
            events.persist(
                new OutboxEventRow(
                    UUID.randomUUID(), OutboxEvent.PLANNING_FINISHED, id, finishedAt));
          }
        });
  }

  /** The outbox events about one run, oldest first. */
  @Transactional
  public List<OutboxEvent> events(UUID timetableId) {
    return events
        .find("timetableId", Sort.ascending("createdAt"), timetableId)
        .stream()
        .map(OutboxEventRow::toEvent)
        .toList();
  }

  /** Runs still marked as solving (after a restart they can no longer finish). */
  @Transactional
  public int failUnfinished(OffsetDateTime now, String reason) {
    return timetables.update(
        "status = :failed, finishedAt = :now, error = :reason where status = :solving",
        Parameters.with("failed", RunStatus.FAILED.name())
            .and("now", now)
            .and("reason", reason)
            .and("solving", RunStatus.SOLVING.name()));
  }

  @Transactional
  public Optional<TimetableRun> find(UUID id) {
    return timetables.findByIdOptional(id).map(TimetableRow::toRun);
  }

  /** Newest first. */
  @Transactional
  public List<TimetableRun> list() {
    return timetables.findAll(Sort.descending("createdAt")).stream()
        .map(TimetableRow::toRun)
        .toList();
  }

  /** The stored assignments as JSON, when the run has finished with a solution. */
  @Transactional
  public Optional<String> solutionJson(UUID id) {
    return timetables.solution(id);
  }
}
