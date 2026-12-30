package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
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
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Imported exam sessions, exam solver runs and their stored placements. */
@ApplicationScoped
public class ExamStore {

  /** A stored session: its row data and the document as JSON. */
  public record StoredSession(
      UUID id, String name, OffsetDateTime importedAt, int examCount, String inputJson) {}

  /** A stored session without its exams: its row data and only the session settings as JSON. */
  public record SessionListing(
      UUID id, String name, OffsetDateTime importedAt, int examCount, String settingsJson) {}

  private final ExamSessionRepository sessions;
  private final ExamScheduleRepository schedules;
  private final ExamEventRepository events;

  ExamStore(
      ExamSessionRepository sessions,
      ExamScheduleRepository schedules,
      ExamEventRepository events) {
    this.sessions = sessions;
    this.schedules = schedules;
    this.events = events;
  }

  @Transactional
  public void saveSession(StoredSession session) {
    sessions.persist(
        new ExamSessionRow(
            session.id(),
            session.name(),
            session.importedAt(),
            session.examCount(),
            session.inputJson()));
  }

  @Transactional
  public Optional<StoredSession> session(UUID id) {
    return sessions.findByIdOptional(id).map(ExamStore::stored);
  }

  /** The sessions with these ids, in one query; an unknown id is left out. */
  @Transactional
  public List<SessionListing> sessions(Set<UUID> ids) {
    return sessions.listings(ids);
  }

  /** Newest first. */
  @Transactional
  public List<SessionListing> sessions() {
    return sessions.listings();
  }

  private static StoredSession stored(ExamSessionRow row) {
    return new StoredSession(row.id, row.name, row.importedAt, row.examCount, row.input);
  }

  /** Stores a new run without a record of its weekly timetable. */
  @Transactional
  public void create(ExamRun run) {
    schedules.persist(new ExamScheduleRow(run));
  }

  /** Stores a new run with the weekly timetable it is planned around, as JSON. */
  @Transactional
  public void create(ExamRun run, String weeklyTimetableJson) {
    schedules.persist(new ExamScheduleRow(run, weeklyTimetableJson));
  }

  /** Records the end of a run that started from no other schedule. */
  @Transactional
  public void finish(
      UUID id,
      RunStatus status,
      OffsetDateTime finishedAt,
      @Nullable String score,
      @Nullable String solutionJson,
      @Nullable String error,
      int unassigned) {
    finish(id, status, finishedAt, score, solutionJson, error, unassigned, null);
  }

  /**
   * Records the end of a run. A solved run becomes a draft and writes one {@code
   * exam-planning-finished} event to the outbox in the same transaction (ADR 0009).
   *
   * @param moved exams the run moved away from its source; empty without a source or a solution
   */
  @Transactional
  public void finish(
      UUID id,
      RunStatus status,
      OffsetDateTime finishedAt,
      @Nullable String score,
      @Nullable String solutionJson,
      @Nullable String error,
      int unassigned,
      @Nullable Integer moved) {
    schedules
        .findByIdOptional(id)
        .ifPresent(row -> {
          row.status = status.name();
          row.finishedAt = finishedAt;
          row.score = score;
          row.solution = solutionJson;
          row.error = error;
          row.unassigned = unassigned;
          row.movedCount = moved;
          row.setPublication(status == RunStatus.SOLVED ? PublicationState.draft() : null);
          if (status == RunStatus.SOLVED) {
            announce(id, finishedAt);
          }
        });
  }

  /**
   * Publishes or cancels a run, recording who and when. Publishing also cancels the schedule of the
   * same session that was published before.
   *
   * @return the run after the step, or empty when it does not exist
   * @throws bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException when the step is not
   *     allowed from the run's state; nothing is changed then
   */
  @Transactional
  public Optional<ExamRun> transition(
      UUID id, Publication.Action action, String by, OffsetDateTime at) {
    if (action == Publication.Action.PUBLISH) {
      schedules.lockSession(id);
    }
    Optional<ExamScheduleRow> found =
        schedules.findByIdOptional(id, LockModeType.PESSIMISTIC_WRITE);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    ExamScheduleRow row = found.get();
    ExamRun next = row.toRun().with(action, by, at);
    if (action == Publication.Action.PUBLISH) {
      schedules
          .find(
              "sessionId = ?1 and publication = ?2 and id <> ?3",
              row.sessionId,
              Publication.PUBLISHED.name(),
              id)
          .withLock(LockModeType.PESSIMISTIC_WRITE)
          .list()
          .forEach(older ->
              older.setPublication(
                  older.toRun().with(Publication.Action.CANCEL, by, at).publication()));
      // The unique index allows no second published row, not even until the commit.
      schedules.flush();
    }
    row.setPublication(next.publication());
    return Optional.of(next);
  }

  /**
   * Saves a schedule in which an exam was moved by hand when it is still at the version the editor
   * loaded, and raises the version by one. The row is locked, so of two editors with the same
   * version only the first one saves. The same transaction writes a new {@code
   * exam-planning-finished} event, so the export service writes the files again (ADR 0009).
   *
   * @param unassigned exams without a time or room after the change
   * @return the new version, or empty when the run does not exist
   * @throws bg.tuvarna.timetable.planning.entity.EditConflictException when the version is not the
   *     stored one or the run is not a solved draft; nothing is changed then
   */
  @Transactional
  public Optional<Integer> saveEdit(
      UUID id, int expectedVersion, String score, String solutionJson, int unassigned) {
    Optional<ExamScheduleRow> found =
        schedules.findByIdOptional(id, LockModeType.PESSIMISTIC_WRITE);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    ExamScheduleRow row = found.get();
    row.toRun().requireEditable(expectedVersion);
    row.solution = solutionJson;
    row.score = score;
    row.unassigned = unassigned;
    row.version++;
    announce(id, OffsetDateTime.now(ZoneOffset.UTC));
    return Optional.of(row.version);
  }

  /** Tells the export service, in the current transaction, that the files have to be written. */
  private void announce(UUID id, OffsetDateTime at) {
    events.persist(
        new ExamEventRow(
            UUID.randomUUID(),
            ExamEventRow.EXAM_PLANNING_FINISHED,
            id,
            at,
            RequestNumber.current()));
  }

  /** Runs still marked as solving (after a restart they can no longer finish). */
  @Transactional
  public int failUnfinished(OffsetDateTime now, String reason) {
    return schedules.update(
        "status = :failed, finishedAt = :now, error = :reason where status = :solving",
        Parameters.with("failed", RunStatus.FAILED.name())
            .and("now", now)
            .and("reason", reason)
            .and("solving", RunStatus.SOLVING.name()));
  }

  @Transactional
  public Optional<ExamRun> find(UUID id) {
    return schedules.listing(id).map(ExamScheduleListing::toRun);
  }

  /** Newest first. */
  @Transactional
  public List<ExamRun> list() {
    return schedules.listings().stream().map(ExamScheduleListing::toRun).toList();
  }

  /** The stored placements as JSON, when the run has finished with a solution. */
  @Transactional
  public Optional<String> solutionJson(UUID id) {
    return schedules.findByIdOptional(id).map(row -> row.solution);
  }

  /** The weekly timetable the run was planned around, as JSON; empty for a run without a record. */
  @Transactional
  public Optional<String> weeklyTimetableJson(UUID id) {
    return schedules.weeklyTimetable(id);
  }

  /** The types of the outbox events about one exam schedule, oldest first. */
  @Transactional
  public List<String> eventTypes(UUID examScheduleId) {
    return events.find("examScheduleId", Sort.ascending("createdAt"), examScheduleId).stream()
        .map(row -> row.type)
        .toList();
  }
}
