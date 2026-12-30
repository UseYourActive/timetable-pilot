package bg.tuvarna.timetable.planning.entity;

import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One solver run.
 *
 * @param id id
 * @param datasetId the imported export it plans
 * @param status solving, solved or failed
 * @param createdAt when it started
 * @param finishedAt when it ended, if it has
 * @param timeLimitSeconds the solver's time limit
 * @param lessonCount weekly classes in the problem
 * @param unassigned classes without a timeslot or room
 * @param score the best score so far, such as "0hard/-12soft"
 * @param error why it failed
 * @param publication draft, published or cancelled once solved; empty while solving or failed
 * @param version grows with every change saved by hand; 0 as the solver left it
 * @param sourceTimetableId the timetable a re-solve started from; empty for a fresh run
 * @param moved classes a solved re-solve moved away from its source; empty otherwise
 * @param replacedTimetableId the published timetable of the dataset that publishing this one
 *     cancelled; empty when there was none
 */
public record TimetableRun(
    UUID id,
    UUID datasetId,
    RunStatus status,
    OffsetDateTime createdAt,
    @Nullable OffsetDateTime finishedAt,
    int timeLimitSeconds,
    int lessonCount,
    int unassigned,
    @Nullable String score,
    @Nullable String error,
    @Nullable PublicationState publication,
    int version,
    @Nullable UUID sourceTimetableId,
    @Nullable Integer moved,
    @Nullable UUID replacedTimetableId) {

  /** A fresh run, not started from another timetable. */
  public TimetableRun(
      UUID id,
      UUID datasetId,
      RunStatus status,
      OffsetDateTime createdAt,
      @Nullable OffsetDateTime finishedAt,
      int timeLimitSeconds,
      int lessonCount,
      int unassigned,
      @Nullable String score,
      @Nullable String error,
      @Nullable PublicationState publication,
      int version) {
    this(
        id,
        datasetId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        unassigned,
        score,
        error,
        publication,
        version,
        null,
        null,
        null);
  }

  /** A run as the solver left it, before any change by hand. */
  public TimetableRun(
      UUID id,
      UUID datasetId,
      RunStatus status,
      OffsetDateTime createdAt,
      @Nullable OffsetDateTime finishedAt,
      int timeLimitSeconds,
      int lessonCount,
      int unassigned,
      @Nullable String score,
      @Nullable String error,
      @Nullable PublicationState publication) {
    this(
        id,
        datasetId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        unassigned,
        score,
        error,
        publication,
        0);
  }

  /** A run without a publication state yet (solving, or not yet saved as solved). */
  public TimetableRun(
      UUID id,
      UUID datasetId,
      RunStatus status,
      OffsetDateTime createdAt,
      @Nullable OffsetDateTime finishedAt,
      int timeLimitSeconds,
      int lessonCount,
      int unassigned,
      @Nullable String score,
      @Nullable String error) {
    this(
        id,
        datasetId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        unassigned,
        score,
        error,
        null);
  }

  /** Whether everybody may see it: it is published (F14, Q004). */
  public boolean isPublic() {
    return publication != null && publication.isPublic();
  }

  /** Whether staff may still change it: it is solved and neither published nor cancelled. */
  public boolean isDraft() {
    return publication != null && publication.state() == Publication.DRAFT;
  }

  /**
   * The same run after a publication step.
   *
   * @throws TransitionNotAllowedException when the step is not allowed, also for a run that is
   *     solving or has failed
   */
  public TimetableRun with(Publication.Action action, String by, OffsetDateTime at) {
    PublicationState current = publication;
    if (status != RunStatus.SOLVED || current == null) {
      throw new TransitionNotAllowedException(null, action);
    }
    PublicationState next =
        action == Publication.Action.PUBLISH ? current.publish(by, at) : current.cancel(by, at);
    return new TimetableRun(
        id,
        datasetId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        unassigned,
        score,
        error,
        next,
        version,
        sourceTimetableId,
        moved,
        replacedTimetableId);
  }

  /** The same run with a newer score while it is solving. */
  public TimetableRun withProgress(@Nullable String newScore, int newUnassigned) {
    return new TimetableRun(
        id,
        datasetId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        newUnassigned,
        newScore,
        error,
        publication,
        version,
        sourceTimetableId,
        moved,
        replacedTimetableId);
  }

  /** The same run, started from another timetable. */
  public TimetableRun from(UUID source) {
    return new TimetableRun(
        id,
        datasetId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        unassigned,
        score,
        error,
        publication,
        version,
        source,
        moved,
        replacedTimetableId);
  }

  /** The same run, published in place of another timetable, or of none. */
  public TimetableRun replacing(@Nullable UUID replaced) {
    return new TimetableRun(
        id,
        datasetId,
        status,
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        unassigned,
        score,
        error,
        publication,
        version,
        sourceTimetableId,
        moved,
        replaced);
  }
}
