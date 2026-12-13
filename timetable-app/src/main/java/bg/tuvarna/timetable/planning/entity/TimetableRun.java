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
    @Nullable String error) {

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
        error);
  }
}
