package bg.tuvarna.timetable.exams.entity;

import bg.tuvarna.timetable.planning.entity.EditConflictException;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One exam solver run, with the same publication states as a weekly timetable (F14).
 *
 * @param id id
 * @param sessionId the imported exam session it plans
 * @param status solving, solved or failed
 * @param createdAt when it started
 * @param finishedAt when it ended, if it has
 * @param timeLimitSeconds the solver's time limit
 * @param examCount exams in the problem
 * @param unassigned exams without a slot or room
 * @param score the best score so far, such as "0hard/-12soft"
 * @param error why it failed
 * @param publication draft, published or cancelled once solved; empty while solving or failed
 * @param version grows by one with every exam moved by hand and saved
 * @param sourceId the exam schedule it started from (F2); empty for a fresh run
 * @param moved how many exams the solver moved away from the source; empty until a run with a
 *     source is solved
 */
public record ExamRun(
    UUID id,
    UUID sessionId,
    RunStatus status,
    OffsetDateTime createdAt,
    @Nullable OffsetDateTime finishedAt,
    int timeLimitSeconds,
    int examCount,
    int unassigned,
    @Nullable String score,
    @Nullable String error,
    @Nullable PublicationState publication,
    int version,
    @Nullable UUID sourceId,
    @Nullable Integer moved) {

  /** What the messages to staff call an exam run. */
  private static final String SUBJECT = "Изпитният график";

  /** A fresh run, which started from no other schedule. */
  public ExamRun(
      UUID id,
      UUID sessionId,
      RunStatus status,
      OffsetDateTime createdAt,
      @Nullable OffsetDateTime finishedAt,
      int timeLimitSeconds,
      int examCount,
      int unassigned,
      @Nullable String score,
      @Nullable String error,
      @Nullable PublicationState publication,
      int version) {
    this(
        id,
        sessionId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        examCount,
        unassigned,
        score,
        error,
        publication,
        version,
        null,
        null);
  }

  /** A run that has just started. */
  public static ExamRun started(
      UUID id, UUID sessionId, OffsetDateTime at, int timeLimitSeconds, int examCount) {
    return new ExamRun(
        id,
        sessionId,
        RunStatus.SOLVING,
        at,
        null,
        timeLimitSeconds,
        examCount,
        examCount,
        null,
        null,
        null,
        0);
  }

  /** Whether everybody may see it: only a published schedule is public (Q004). */
  public boolean isPublic() {
    return publication != null && publication.isPublic();
  }

  /** Whether it was withdrawn; it is kept but listed only when asked for. */
  public boolean isCancelled() {
    return publication != null && publication.state() == Publication.CANCELLED;
  }

  /**
   * Checks that an exam of this run may be moved by hand (F2, F15).
   *
   * @param loadedVersion the version the editor loaded
   * @throws EditConflictException when the run is not a solved draft, or the version is another one
   */
  public void requireEditable(int loadedVersion) {
    requireDraft();
    if (loadedVersion != version) {
      throw EditConflictException.staleVersion(SUBJECT, loadedVersion, version);
    }
  }

  /**
   * Checks that this run is a solved draft, whatever its version.
   *
   * @throws EditConflictException when it is not
   */
  public void requireDraft() {
    PublicationState current = publication;
    Publication state = current == null ? Publication.DRAFT : current.state();
    if (status != RunStatus.SOLVED || state != Publication.DRAFT) {
      throw EditConflictException.notADraft(SUBJECT, status, state);
    }
  }

  /**
   * The same run after a publication step.
   *
   * @throws TransitionNotAllowedException when the step is not allowed, also for a run that is
   *     solving or has failed
   */
  public ExamRun with(Publication.Action action, String by, OffsetDateTime at) {
    PublicationState current = publication;
    if (status != RunStatus.SOLVED || current == null) {
      throw new TransitionNotAllowedException(null, action);
    }
    PublicationState next =
        action == Publication.Action.PUBLISH ? current.publish(by, at) : current.cancel(by, at);
    return new ExamRun(
        id,
        sessionId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        examCount,
        unassigned,
        score,
        error,
        next,
        version,
        sourceId,
        moved);
  }

  /** The same run with a newer score and unassigned count. */
  public ExamRun withProgress(@Nullable String newScore, int newUnassigned) {
    return new ExamRun(
        id,
        sessionId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        examCount,
        newUnassigned,
        newScore,
        error,
        publication,
        version,
        sourceId,
        moved);
  }

  /**
   * Checks that a new run of a session may start from this one (F2). Its publication does not
   * matter: a draft, a published and a cancelled schedule are all solved.
   *
   * @throws IllegalArgumentException when this run belongs to another session
   * @throws EditConflictException when it is still solving or has failed
   */
  public void requireSourceFor(UUID session) {
    if (!sessionId.equals(session)) {
      throw new IllegalArgumentException(
          "Изпитният график " + id + " е от друга сесия: изберете график от същата сесия");
    }
    if (status != RunStatus.SOLVED) {
      throw new EditConflictException(
          "Ново изчисляване може да започне само от готов изпитен график: "
              + (status == RunStatus.SOLVING
                  ? "избраният още се изчислява"
                  : "изчисляването на избрания е неуспешно"));
    }
  }

  /** The same run, started from another schedule of its session; empty for a fresh run. */
  public ExamRun from(@Nullable UUID source) {
    return new ExamRun(
        id,
        sessionId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        examCount,
        unassigned,
        score,
        error,
        publication,
        version,
        source,
        moved);
  }
}
