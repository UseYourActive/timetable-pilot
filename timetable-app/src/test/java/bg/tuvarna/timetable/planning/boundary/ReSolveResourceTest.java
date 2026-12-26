package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

/** Pinning classes and re-solving from an existing timetable through the API (F2). */
@QuarkusTest
@Tag("component")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class ReSolveResourceTest {

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject ObjectMapper mapper;

  private UUID datasetId;
  private Lesson first;
  private Lesson second;

  /** Imports the sample once and picks two classes. */
  @BeforeEach
  void sample() {
    if (datasetId != null) {
      return;
    }
    datasetId =
        UUID.fromString(
            given()
                .contentType(ContentType.JSON)
                .body(Fixtures.sampleJson())
                .post("/api/datasets")
                .then()
                .statusCode(201)
                .extract()
                .path("id"));
    Timetable timetable = service.solution(solved("[]")).orElseThrow();
    first = timetable.getLessons().get(0);
    second = timetable.getLessons().get(1);
  }

  @Test
  void pinning_is_saved_with_the_assignments_and_raises_the_version() {
    UUID id = solved(twoPlaced());
    pin(id, List.of(first.getId()), true, 0).then().statusCode(200).body("version", equalTo(1));
    assertThat(lesson(id, first.getId()).isPinned()).isTrue();
    assertThat(lesson(id, second.getId()).isPinned()).isFalse();

    pin(id, List.of(first.getId()), false, 1).then().statusCode(200).body("version", equalTo(2));
    assertThat(lesson(id, first.getId()).isPinned()).isFalse();
  }

  @Test
  void pinning_with_an_old_version_is_409_and_unknown_or_unplaced_classes_400() {
    UUID id = solved(twoPlaced());
    pin(id, List.of(first.getId()), true, 0).then().statusCode(200);
    pin(id, List.of(second.getId()), true, 0).then().statusCode(409);
    pin(id, List.of("gone"), true, 1).then().statusCode(400);
    String unplaced = service.solution(id).orElseThrow().getLessons().get(2).getId();
    pin(id, List.of(unplaced), true, 1).then().statusCode(400);
    pin(id, List.of(), true, 1).then().statusCode(400);
    pin(UUID.randomUUID(), List.of(first.getId()), true, 0).then().statusCode(404);
  }

  @Test
  void re_solving_keeps_pinned_classes_and_remembers_its_source() throws Exception {
    UUID source = solved(twoPlaced());
    pin(source, List.of(first.getId(), second.getId()), true, 0).then().statusCode(200);

    String id =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 3, "fromTimetableId", source))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .body("sourceTimetableId", equalTo(source.toString()))
            .extract()
            .path("id");
    UUID run = UUID.fromString(id);
    waitUntilSolved(run);

    given()
        .get("/api/timetables/" + run)
        .then()
        .statusCode(200)
        .body("sourceTimetableId", equalTo(source.toString()))
        .body("moved", notNullValue());
    Lesson keptFirst = lesson(run, first.getId());
    Lesson keptSecond = lesson(run, second.getId());
    assertThat(keptFirst.getTimeslot()).isEqualTo(first.getCandidateTimeslots().get(0));
    assertThat(keptFirst.getRoom()).isEqualTo(first.getCandidateRooms().get(0));
    assertThat(keptFirst.isPinned()).isTrue();
    assertThat(keptSecond.getTimeslot()).isEqualTo(second.getCandidateTimeslots().get(1));
    assertThat(keptSecond.getRoom()).isEqualTo(second.getCandidateRooms().get(0));
  }

  @Test
  void a_fresh_run_has_no_source_and_no_moved_count() throws Exception {
    String id =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 1))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .extract()
            .path("id");
    waitUntilSolved(UUID.fromString(id));
    given()
        .get("/api/timetables/" + id)
        .then()
        .body("sourceTimetableId", equalTo(null))
        .body("moved", equalTo(null));
  }

  @Test
  void re_solving_an_unknown_failed_or_foreign_source_is_refused() {
    start(UUID.randomUUID(), datasetId).then().statusCode(404);

    UUID failed = UUID.randomUUID();
    TimetableRun run = run(failed);
    store.create(run);
    store.finish(failed, RunStatus.FAILED, run.createdAt(), null, null, "boom");
    start(failed, datasetId).then().statusCode(409);

    String other =
        given()
            .contentType(ContentType.JSON)
            .body(Fixtures.sampleJson())
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .extract()
            .path("id");
    start(solved("[]"), UUID.fromString(other)).then().statusCode(400);
  }

  private String twoPlaced() {
    try {
      return mapper.writeValueAsString(
          List.of(
              assignment(first, 0),
              // A different start time, so the two never clash even with one teacher.
              assignment(second, 1)));
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  private static Assignment assignment(Lesson lesson, int slot) {
    var timeslot = lesson.getCandidateTimeslots().get(slot);
    return new Assignment(
        lesson.getId(),
        timeslot.day(),
        timeslot.startHour(),
        lesson.getCandidateRooms().get(0).id());
  }

  private Lesson lesson(UUID id, String lessonId) {
    return service.solution(id).orElseThrow().getLessons().stream()
        .filter(lesson -> lesson.getId().equals(lessonId))
        .findFirst()
        .orElseThrow();
  }

  private static io.restassured.response.Response pin(
      UUID id, List<String> lessonIds, boolean pinned, int version) {
    return given()
        .contentType(ContentType.JSON)
        .body(Map.of("lessonIds", lessonIds, "pinned", pinned, "version", version))
        .post("/api/timetables/" + id + "/pins");
  }

  private static io.restassured.response.Response start(UUID source, UUID dataset) {
    return given()
        .contentType(ContentType.JSON)
        .body(Map.of("datasetId", dataset, "timeLimitSeconds", 1, "fromTimetableId", source))
        .post("/api/timetables");
  }

  private static void waitUntilSolved(UUID id) throws InterruptedException {
    for (int i = 0; i < 60; i++) {
      var response = given().get("/api/timetables/" + id).then().extract();
      Object status = response.path("status");
      if (!"SOLVING".equals(status)) {
        assertThat(status).as(response.asString()).isEqualTo("SOLVED");
        return;
      }
      Thread.sleep(500);
    }
    throw new AssertionError("Solver did not finish");
  }

  private UUID solved(String solution) {
    UUID id = UUID.randomUUID();
    TimetableRun run = run(id);
    store.create(run);
    store.finish(
        id, RunStatus.SOLVED, run.createdAt().plusSeconds(1), "0hard/0soft", solution, null);
    return id;
  }

  private TimetableRun run(UUID id) {
    return new TimetableRun(
        id,
        datasetId,
        RunStatus.SOLVING,
        OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
        null,
        60,
        0,
        0,
        null,
        null);
  }
}
