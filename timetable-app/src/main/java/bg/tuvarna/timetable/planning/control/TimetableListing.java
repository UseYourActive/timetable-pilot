package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * A {@link TimetableRow} without its solution: what lists and lookups of runs need (#538). The
 * components have the names of the fields of the row, because Panache selects them by name.
 */
record TimetableListing(
    UUID id,
    UUID datasetId,
    String status,
    OffsetDateTime createdAt,
    @Nullable OffsetDateTime finishedAt,
    int timeLimitSeconds,
    int lessonCount,
    int unassigned,
    @Nullable String score,
    @Nullable String error,
    @Nullable String publication,
    @Nullable OffsetDateTime publishedAt,
    @Nullable String publishedBy,
    @Nullable OffsetDateTime cancelledAt,
    @Nullable String cancelledBy,
    int version,
    @Nullable UUID sourceTimetableId,
    @Nullable Integer movedCount,
    @Nullable UUID replacedTimetableId) {

  /** The domain record of the run. */
  TimetableRun toRun() {
    String stored = publication;
    PublicationState state =
        stored == null
            ? null
            : new PublicationState(
                Publication.valueOf(stored), publishedAt, publishedBy, cancelledAt, cancelledBy);
    return new TimetableRun(
        id,
        datasetId,
        RunStatus.valueOf(status),
        createdAt,
        finishedAt,
        timeLimitSeconds,
        lessonCount,
        unassigned,
        score,
        error,
        state,
        version,
        sourceTimetableId,
        movedCount,
        replacedTimetableId);
  }
}
