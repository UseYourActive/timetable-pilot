package bg.tuvarna.timetable.exams.entity;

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
    @Nullable PublicationState publication) {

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
        null);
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
        next);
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
        publication);
  }
}
