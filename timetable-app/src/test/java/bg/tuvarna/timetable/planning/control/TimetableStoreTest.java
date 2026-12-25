package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.datasets.control.DatasetStore;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Solver runs kept through Panache: the solution JSONB round trip and runs a restart cut off. */
@QuarkusTest
@Tag("component")
class TimetableStoreTest {

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject DatasetStore datasets;
  @Inject ObjectMapper mapper;

  @Test
  void an_unfinished_run_is_marked_as_failed_at_startup() {
    TimetableRun run = solving(dataset());
    store.create(run);

    service.onStart(null);

    assertThat(store.find(run.id()))
        .hasValueSatisfying(
            found -> {
              assertThat(found.status()).isEqualTo(RunStatus.FAILED);
              assertThat(found.finishedAt()).isNotNull();
              assertThat(found.error()).isEqualTo("Прекъснато от рестарт");
              assertThat(found.createdAt()).isEqualTo(run.createdAt());
            });
  }

  @Test
  void a_finished_run_keeps_its_score_and_assignments_unchanged() throws Exception {
    TimetableRun run = solving(dataset());
    store.create(run);
    String solution =
        "[{\"lessonId\":\"L-1\",\"day\":\"MONDAY\",\"hour\":1,\"roomId\":\"408 ТВ\"},"
            + "{\"lessonId\":\"L-2\",\"day\":null,\"hour\":null,\"roomId\":null}]";
    OffsetDateTime finished = run.createdAt().plusSeconds(5);

    store.finish(run.id(), RunStatus.SOLVED, finished, "0hard/-3soft", solution, null);

    assertThat(store.find(run.id()))
        .hasValueSatisfying(
            found -> {
              assertThat(found.status()).isEqualTo(RunStatus.SOLVED);
              assertThat(found.finishedAt()).isEqualTo(finished);
              assertThat(found.score()).isEqualTo("0hard/-3soft");
              assertThat(found.error()).isNull();
            });
    assertThat(store.solutionJson(run.id())).isPresent();
    assertThat(mapper.readTree(store.solutionJson(run.id()).orElseThrow()))
        .isEqualTo(mapper.readTree(solution));
    assertThat(store.list()).extracting(TimetableRun::id).contains(run.id());
  }

  @Test
  void a_run_without_a_solution_has_no_assignments() {
    TimetableRun run = solving(dataset());
    store.create(run);

    store.finish(run.id(), RunStatus.FAILED, run.createdAt(), null, null, "boom");

    assertThat(store.solutionJson(run.id())).isEmpty();
    assertThat(store.solutionJson(UUID.randomUUID())).isEmpty();
    assertThat(store.find(run.id())).map(TimetableRun::error).contains("boom");
  }

  private UUID dataset() {
    DatasetInfo info =
        new DatasetInfo(
            UUID.randomUUID(),
            "runs",
            OffsetDateTime.now(ZoneOffset.UTC),
            new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0),
            List.of());
    datasets.save(info, "{\"teachers\":[]}");
    return info.id();
  }

  private static TimetableRun solving(UUID datasetId) {
    return new TimetableRun(
        UUID.randomUUID(),
        datasetId,
        RunStatus.SOLVING,
        OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
        null,
        60,
        2,
        0,
        null,
        null);
  }
}
