package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TransitionNotAllowedException;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Exam runs in the database: restart, publication steps and stored placements. */
@QuarkusTest
@Tag("component")
class ExamScheduleServiceTest {

  @Inject ExamScheduleService service;
  @Inject ExamStore store;

  private UUID session() {
    return service.importSession(ExamSolveFixtures.synthetic(), "restart").id();
  }

  @Test
  void a_restart_marks_an_interrupted_run_as_failed() {
    UUID id = UUID.randomUUID();
    store.create(ExamRun.started(id, session(), OffsetDateTime.now(ZoneOffset.UTC), 60, 11));

    service.onStart(null);

    ExamRun run = store.find(id).orElseThrow();
    assertThat(run.status()).isEqualTo(RunStatus.FAILED);
    assertThat(run.error()).isEqualTo("Прекъснато от рестарт");
    assertThat(run.finishedAt()).isNotNull();
    assertThat(run.publication()).isNull();
  }

  @Test
  void a_failed_run_cannot_be_published_and_writes_no_event() {
    UUID id = UUID.randomUUID();
    store.create(ExamRun.started(id, session(), OffsetDateTime.now(ZoneOffset.UTC), 60, 11));
    store.finish(id, RunStatus.FAILED, OffsetDateTime.now(ZoneOffset.UTC), null, null, "x", 11);

    assertThatThrownBy(() -> service.publish(id, "maria"))
        .isInstanceOf(TransitionNotAllowedException.class);
    assertThat(store.eventTypes(id)).isEmpty();
    assertThat(service.publish(UUID.randomUUID(), "maria")).isEmpty();
  }

  @Test
  void a_solved_run_is_a_draft_with_one_event_and_its_placements_are_loaded_back() {
    UUID id = UUID.randomUUID();
    store.create(ExamRun.started(id, session(), OffsetDateTime.now(ZoneOffset.UTC), 60, 11));
    String placements =
        "[{\"examId\":\"sit2-math\",\"date\":\"2027-01-26\",\"start\":\"08:00\","
            + "\"roomId\":\""
            + firstLectureHall(id)
            + "\"}]";
    store.finish(
        id,
        RunStatus.SOLVED,
        OffsetDateTime.now(ZoneOffset.UTC),
        "0hard/0soft",
        placements,
        null,
        10);

    ExamRun run = service.find(id).orElseThrow();
    assertThat(run.publication().state()).isEqualTo(Publication.DRAFT);
    assertThat(run.unassigned()).isEqualTo(10);
    assertThat(store.eventTypes(id)).containsExactly("exam-planning-finished");
    var math =
        service.schedule(id).orElseThrow().getExams().stream()
            .filter(e -> e.getId().equals("sit2-math"))
            .findFirst()
            .orElseThrow();
    assertThat(math.assignedSlot().date()).hasToString("2027-01-26");
    assertThat(service.violations(id)).isPresent();
  }

  private String firstLectureHall(UUID id) {
    return service.schedule(id).orElseThrow().getExams().stream()
        .filter(e -> e.getId().equals("sit2-math"))
        .findFirst()
        .orElseThrow()
        .getCandidateRooms()
        .get(0)
        .id();
  }
}
