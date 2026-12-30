package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.OutboxEvent;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.requests.entity.RequestNumber;
import io.quarkus.panache.common.Parameters;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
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
   * outbox in the same transaction (ADR 0009), so either both are stored or neither. The number of
   * unplaced classes stays as it was at the start of the run.
   */
  @Transactional
  public void finish(
      UUID id,
      RunStatus status,
      OffsetDateTime finishedAt,
      @Nullable String score,
      @Nullable String solutionJson,
      @Nullable String error) {
    int unassigned = timetables.findByIdOptional(id).map(row -> row.unassigned).orElse(0);
    finish(id, status, finishedAt, score, solutionJson, error, null, unassigned);
  }

  /** Records the end of a run, with the number of moved (re-solve) and of unplaced classes. */
  @Transactional
  public void finish(
      UUID id,
      RunStatus status,
      OffsetDateTime finishedAt,
      @Nullable String score,
      @Nullable String solutionJson,
      @Nullable String error,
      @Nullable Integer moved,
      int unassigned) {
    timetables
        .findByIdOptional(id)
        .ifPresent(row -> {
          row.status = status.name();
          row.finishedAt = finishedAt;
          row.score = score;
          row.solution = solutionJson;
          row.error = error;
          row.movedCount = moved;
          row.unassigned = unassigned;
          row.setPublication(status == RunStatus.SOLVED ? PublicationState.draft() : null);
          if (status == RunStatus.SOLVED) {
            announce(id, finishedAt);
          }
        });
  }

  /**
   * Locks the dataset of a run until the current transaction ends, as publishing does, so what is
   * stored for the published timetable is not checked while another one takes its place. Call it
   * before the run is read.
   */
  @Transactional(Transactional.TxType.MANDATORY)
  public void lockDataset(UUID id) {
    timetables.lockDataset(id);
  }

  /**
   * Publishes or cancels a run, recording who and when. Publishing also cancels the timetable of
   * the same dataset that was published before, so a dataset has at most one published timetable,
   * and the run remembers which one it replaced (#894).
   *
   * @return the run after the step, or empty when it does not exist
   * @throws bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException when the step is not
   *     allowed from the run's state; nothing is changed then
   */
  @Transactional
  public Optional<TimetableRun> transition(
      UUID id, Publication.Action action, String by, OffsetDateTime at) {
    if (action == Publication.Action.PUBLISH) {
      timetables.lockDataset(id);
    }
    Optional<TimetableRow> found = timetables.findByIdOptional(id, LockModeType.PESSIMISTIC_WRITE);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    TimetableRow row = found.get();
    TimetableRun next = row.toRun().with(action, by, at);
    if (action == Publication.Action.PUBLISH) {
      Optional<TimetableRow> replaced =
          timetables
              .find(
                  "datasetId = ?1 and publication = ?2 and id <> ?3",
                  row.datasetId,
                  Publication.PUBLISHED.name(),
                  id)
              .withLock(LockModeType.PESSIMISTIC_WRITE)
              .singleResultOptional();
      replaced.ifPresent(older ->
          older.setPublication(
              older.toRun().with(Publication.Action.CANCEL, by, at).publication()));
      next = next.replacing(replaced.map(older -> older.id).orElse(null));
      // The unique index allows no second published row, not even until the commit.
      timetables.flush();
    }
    row.setPublication(next.publication());
    row.replacedTimetableId = next.replacedTimetableId();
    return Optional.of(next);
  }

  /**
   * Saves a timetable whose classes were moved by hand when it is still at the version the editor
   * loaded, and raises the version by one. The row is locked, so of two editors with the same
   * version only the first one saves. The same transaction writes a new {@code planning-finished}
   * event, so the export service writes the files again (ADR 0009).
   *
   * @param unassigned classes without a time or room after the change
   * @return the new version, or empty when the run does not exist
   * @throws EditConflictException when the version is older than the stored one or the run is not a
   *     solved draft; nothing is changed then
   */
  @Transactional
  public Optional<Integer> saveEdit(
      UUID id, int expectedVersion, String score, String solutionJson, int unassigned) {
    Optional<Integer> version = save(id, expectedVersion, score, solutionJson, unassigned);
    if (version.isPresent()) {
      announce(id, OffsetDateTime.now(ZoneOffset.UTC));
    }
    return version;
  }

  /**
   * Saves changed pins under the same conditions as {@link #saveEdit}. No class gets another place,
   * so the exported files stay right and no event is written.
   *
   * @return the new version, or empty when the run does not exist
   * @throws EditConflictException as {@link #saveEdit}
   */
  @Transactional
  public Optional<Integer> savePins(
      UUID id, int expectedVersion, String score, String solutionJson, int unassigned) {
    return save(id, expectedVersion, score, solutionJson, unassigned);
  }

  private Optional<Integer> save(
      UUID id, int expectedVersion, String score, String solutionJson, int unassigned) {
    Optional<TimetableRow> found = timetables.findByIdOptional(id, LockModeType.PESSIMISTIC_WRITE);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    TimetableRow row = found.get();
    TimetableRun run = row.toRun();
    PublicationState publication = run.publication();
    if (run.status() != RunStatus.SOLVED
        || publication == null
        || publication.state() != Publication.DRAFT) {
      throw EditConflictException.notADraft(
          run.status(), publication == null ? Publication.DRAFT : publication.state());
    }
    if (row.version != expectedVersion) {
      throw EditConflictException.staleVersion(expectedVersion, row.version);
    }
    row.solution = solutionJson;
    row.score = score;
    row.unassigned = unassigned;
    row.version++;
    return Optional.of(row.version);
  }

  /** Tells the export service, in the current transaction, that the files have to be written. */
  private void announce(UUID id, OffsetDateTime at) {
    events.persist(
        new OutboxEventRow(
            UUID.randomUUID(), OutboxEvent.PLANNING_FINISHED, id, at, RequestNumber.current()));
  }

  /**
   * The dates of the term, the part-time period or the academic calendar changed, so the files of
   * every solved draft or published timetable are old (#543): writes one event for each. Called
   * inside the transaction of the change ({@link ChangedDatesObserver}).
   */
  @Transactional
  public void announceChangedDates() {
    OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
    timetables
        .solvedIn(List.of(Publication.DRAFT, Publication.PUBLISHED))
        .forEach(id -> announce(id, now));
  }

  /**
   * A class of the dataset is not held on a date, or is held again, so the calendars of its solved
   * drafts and its published timetable are old (#887): writes one event for each. Called inside the
   * transaction of the change ({@link ChangedDatesObserver}).
   */
  @Transactional
  public void announceCancellations(UUID datasetId) {
    OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
    timetables
        .solvedIn(datasetId, List.of(Publication.DRAFT, Publication.PUBLISHED))
        .forEach(id -> announce(id, now));
  }

  /**
   * Whether the stored export files can show the saved classes and dates. Every change after the
   * end of the run (a move, other dates, a class not held) writes an event of its own, so the files
   * are right when there is only the event of the end, and otherwise once the export service has
   * handled all of them. Until then a file may be older than the last change.
   */
  @Transactional
  public boolean exportIsCurrent(UUID timetableId) {
    List<OutboxEvent> all = events(timetableId);
    return all.size() <= 1
        || all.stream().allMatch(event -> event.state() == OutboxEvent.State.HANDLED);
  }

  /** The outbox events about one run, oldest first. */
  @Transactional
  public List<OutboxEvent> events(UUID timetableId) {
    return events.find("timetableId", Sort.ascending("createdAt"), timetableId).stream()
        .map(OutboxEventRow::toEvent)
        .toList();
  }

  /**
   * Fails the runs still marked as solving (after a restart they can no longer finish). Nothing of
   * them is stored, so all their classes are unplaced.
   */
  @Transactional
  public int failUnfinished(OffsetDateTime now, String reason) {
    return timetables.update(
        "status = :failed, finishedAt = :now, error = :reason,"
            + " unassigned = lessonCount where status = :solving",
        Parameters.with("failed", RunStatus.FAILED.name())
            .and("now", now)
            .and("reason", reason)
            .and("solving", RunStatus.SOLVING.name()));
  }

  @Transactional
  public Optional<TimetableRun> find(UUID id) {
    return timetables.listing(id).map(TimetableListing::toRun);
  }

  /** Newest first. */
  @Transactional
  public List<TimetableRun> list() {
    return timetables.listings().stream().map(TimetableListing::toRun).toList();
  }

  /** The stored assignments as JSON, when the run has finished with a solution. */
  @Transactional
  public Optional<String> solutionJson(UUID id) {
    return timetables.solution(id);
  }
}
