package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.db.Tables.TIMETABLE;

import bg.tuvarna.timetable.db.tables.records.TimetableRecord;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jooq.DSLContext;
import org.jooq.JSON;
import org.jspecify.annotations.Nullable;

/** Solver runs and their stored solutions. */
@ApplicationScoped
public class TimetableStore {

  private final DSLContext dsl;

  public TimetableStore(DSLContext dsl) {
    this.dsl = dsl;
  }

  public void create(TimetableRun run) {
    dsl.insertInto(TIMETABLE)
        .set(TIMETABLE.ID, run.id())
        .set(TIMETABLE.DATASET_ID, run.datasetId())
        .set(TIMETABLE.STATUS, run.status().name())
        .set(TIMETABLE.CREATED_AT, run.createdAt())
        .set(TIMETABLE.TIME_LIMIT_SECONDS, run.timeLimitSeconds())
        .set(TIMETABLE.LESSON_COUNT, run.lessonCount())
        .execute();
  }

  /** Records the end of a run. */
  public void finish(
      UUID id,
      RunStatus status,
      OffsetDateTime finishedAt,
      @Nullable String score,
      @Nullable String solutionJson,
      @Nullable String error) {
    dsl.update(TIMETABLE)
        .set(TIMETABLE.STATUS, status.name())
        .set(TIMETABLE.FINISHED_AT, finishedAt)
        .set(TIMETABLE.SCORE, score)
        .set(TIMETABLE.SOLUTION, solutionJson == null ? null : JSON.valueOf(solutionJson))
        .set(TIMETABLE.ERROR, error)
        .where(TIMETABLE.ID.eq(id))
        .execute();
  }

  /** Runs still marked as solving (after a restart they can no longer finish). */
  public int failUnfinished(OffsetDateTime now, String reason) {
    return dsl.update(TIMETABLE)
        .set(TIMETABLE.STATUS, RunStatus.FAILED.name())
        .set(TIMETABLE.FINISHED_AT, now)
        .set(TIMETABLE.ERROR, reason)
        .where(TIMETABLE.STATUS.eq(RunStatus.SOLVING.name()))
        .execute();
  }

  public Optional<TimetableRun> find(UUID id) {
    return dsl.selectFrom(TIMETABLE).where(TIMETABLE.ID.eq(id)).fetchOptional(TimetableStore::run);
  }

  /** Newest first. */
  public List<TimetableRun> list() {
    return dsl.selectFrom(TIMETABLE)
        .orderBy(TIMETABLE.CREATED_AT.desc())
        .fetch(TimetableStore::run);
  }

  /** The stored assignments as JSON, when the run has finished with a solution. */
  public Optional<String> solutionJson(UUID id) {
    return dsl.select(TIMETABLE.SOLUTION)
        .from(TIMETABLE)
        .where(TIMETABLE.ID.eq(id))
        .fetchOptional(TIMETABLE.SOLUTION)
        .map(JSON::data);
  }

  private static TimetableRun run(TimetableRecord r) {
    return new TimetableRun(
        r.getId(),
        r.getDatasetId(),
        RunStatus.valueOf(r.getStatus()),
        r.getCreatedAt(),
        r.getFinishedAt(),
        r.getTimeLimitSeconds(),
        r.getLessonCount(),
        0,
        r.getScore(),
        r.getError());
  }
}
