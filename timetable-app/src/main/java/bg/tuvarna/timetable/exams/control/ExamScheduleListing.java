package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * An {@link ExamScheduleRow} without its large JSON columns: what lists and lookups of runs need
 * (#538). The components have the names of the fields of the row, because Panache selects them by
 * name.
 */
record ExamScheduleListing(
    UUID id,
    UUID sessionId,
    String status,
    OffsetDateTime createdAt,
    @Nullable OffsetDateTime finishedAt,
    int timeLimitSeconds,
    int examCount,
    int unassigned,
    @Nullable String score,
    @Nullable String error,
    @Nullable String publication,
    @Nullable OffsetDateTime publishedAt,
    @Nullable String publishedBy,
    @Nullable OffsetDateTime cancelledAt,
    @Nullable String cancelledBy,
    int version,
    @Nullable UUID sourceExamScheduleId,
    @Nullable Integer movedCount) {

  /** The domain record of the run. */
  ExamRun toRun() {
    String stored = publication;
    PublicationState state =
        stored == null
            ? null
            : new PublicationState(
                Publication.valueOf(stored), publishedAt, publishedBy, cancelledAt, cancelledBy);
    return new ExamRun(
        id,
        sessionId,
        RunStatus.valueOf(status),
        createdAt,
        finishedAt,
        timeLimitSeconds,
        examCount,
        unassigned,
        score,
        error,
        state,
        version,
        sourceExamScheduleId,
        movedCount);
  }
}
