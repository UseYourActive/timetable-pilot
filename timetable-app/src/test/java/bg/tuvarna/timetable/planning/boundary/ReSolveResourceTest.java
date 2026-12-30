package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.planning.control.ChangedRooms;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;
import jakarta.inject.Inject;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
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
  @Inject RoomCatalog rooms;
  @Inject AgroalDataSource dataSource;

  private List<CatalogRoom> roomsBefore;
  private UUID datasetId;
  private Lesson first;
  private Lesson second;

  /** Remembers the rooms before every test; imports the sample once and picks two classes. */
  @BeforeEach
  void roomsAndSample() {
    roomsBefore = rooms.catalogRooms();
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

  @AfterEach
  void restoreRooms() throws SQLException {
    ChangedRooms.restore(rooms, dataSource, roomsBefore);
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
  void the_sheets_of_a_draft_mark_only_the_pinned_classes() {
    UUID id = solved(twoPlaced());
    // Read once before, so the pin has to replace the sheets kept in memory (#423).
    assertThat(pinnedOnSheets(id)).containsOnlyNulls().hasSize(2);

    pin(id, List.of(first.getId()), true, 0).then().statusCode(200);
    Map<String, Object> pinned = new HashMap<>();
    pinned.put(first.getId(), true);
    pinned.put(second.getId(), null);
    assertThat(pinnedByClass(id)).isEqualTo(pinned);

    pin(id, List.of(first.getId()), false, 1).then().statusCode(200);
    assertThat(pinnedOnSheets(id)).containsOnlyNulls().hasSize(2);
  }

  @Test
  void the_sheets_of_a_published_timetable_have_no_pins() {
    UUID id = solved(twoPlaced());
    pin(id, List.of(first.getId()), true, 0).then().statusCode(200);
    assertThat(pinnedByClass(id)).containsEntry(first.getId(), true);

    given().post("/api/timetables/" + id + "/publish").then().statusCode(200);
    assertThat(pinnedOnSheets(id)).containsOnlyNulls().hasSize(2);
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
    // The sheets of the new draft mark exactly the classes pinned in its source (#558).
    Map<String, Object> marks = pinnedByClass(run);
    assertThat(marks).hasSizeGreaterThan(2);
    marks.values().removeIf(Objects::isNull);
    assertThat(marks).containsOnlyKeys(first.getId(), second.getId()).doesNotContainValue(false);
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
  void re_solving_an_unknown_or_failed_source_is_refused() {
    start(UUID.randomUUID(), datasetId).then().statusCode(404);

    UUID failed = UUID.randomUUID();
    TimetableRun run = run(failed);
    store.create(run);
    store.finish(failed, RunStatus.FAILED, run.createdAt(), null, null, "boom");
    int before = service.list(true).size();
    start(failed, datasetId).then().statusCode(409);
    start(failed, correctedImport()).then().statusCode(409);
    start(solved("[]"), UUID.randomUUID()).then().statusCode(404);
    assertThat(service.list(true)).as("only the source of the last request").hasSize(before + 1);
  }

  @Test
  void a_run_of_a_corrected_import_starts_from_the_timetable_of_the_older_one() throws Exception {
    List<Lesson> older = service.solution(solved("[]")).orElseThrow().getLessons();
    List<Lesson> card =
        older.stream()
            .filter(lesson -> lesson.getId().startsWith(Fixtures.CORRECTED_CARD + "/r"))
            .toList();
    // Of the removed class and its twins only the last one is left without a pair.
    Lesson removed = card.getFirst();
    Lesson lost =
        older.stream()
            .filter(lesson -> lesson.getTeacher().id().equals(removed.getTeacher().id()))
            .filter(lesson -> lesson.getSpec().subject().equals(removed.getSpec().subject()))
            .filter(lesson -> lesson.getSpec().type() == removed.getSpec().type())
            .filter(lesson -> lesson.getGroups().equals(removed.getGroups()))
            .filter(lesson -> lesson.getWeeks().equals(removed.getWeeks()))
            .toList()
            .getLast();
    Lesson kept = card.get(1);
    UUID source =
        solved(mapper.writeValueAsString(List.of(assignment(lost, 0), assignment(kept, 1))));
    pin(source, List.of(lost.getId(), kept.getId()), true, 0).then().statusCode(200);
    UUID corrected = correctedImport();

    String id =
        start(source, corrected)
            .then()
            .statusCode(202)
            .body("datasetId", equalTo(corrected.toString()))
            .body("sourceTimetableId", equalTo(source.toString()))
            .extract()
            .path("id");
    UUID run = UUID.fromString(id);
    waitUntilSolved(run);

    given()
        .get("/api/timetables/" + run)
        .then()
        .body("sourceTimetableId", equalTo(source.toString()))
        .body("moved", notNullValue());
    assertThat(service.solution(run).orElseThrow().getLessons())
        .filteredOn(Lesson::isPinned)
        .singleElement()
        .satisfies(lesson -> {
          assertThat(lesson.getId()).isNotEqualTo(kept.getId());
          assertThat(lesson.getSpec().subject()).isEqualTo(kept.getSpec().subject());
          assertThat(lesson.getGroups()).isEqualTo(kept.getGroups());
          assertThat(lesson.getTeacher().id()).isEqualTo(kept.getTeacher().id());
          assertThat(lesson.getTimeslot()).isEqualTo(kept.getCandidateTimeslots().get(1));
          assertThat(lesson.getRoom()).isEqualTo(kept.getCandidateRooms().get(0));
        });
  }

  private static UUID correctedImport() {
    return UUID.fromString(
        given()
            .contentType(ContentType.JSON)
            .body(Fixtures.correctedSampleJson())
            .post("/api/datasets")
            .then()
            .statusCode(201)
            .extract()
            .path("id"));
  }

  /**
   * Two classes in one room, the first pinned; then the room is closed (#891). The stored timetable
   * keeps both, a re-solve takes both out.
   */
  @Test
  void a_closed_room_keeps_its_stored_classes_but_a_re_solve_leaves_it() throws Exception {
    Room room = first.getCandidateRooms().getFirst();
    UUID source = solved(placedIn(room));
    pin(source, List.of(first.getId()), true, 0).then().statusCode(200);
    assertThat(roomsOnSheets(source)).hasSize(2).containsOnly(room.id());

    correct(room, room.type().name(), room.capacity(), true);

    assertThat(service.assignments(source).orElseThrow().getLessons())
        .filteredOn(Lesson::isAssigned)
        .hasSize(2)
        .allMatch(lesson -> lesson.assignedRoom().id().equals(room.id()));
    assertThat(lesson(source, first.getId()).assignedRoom().id()).isEqualTo(room.id());
    assertThat(lesson(source, first.getId()).isPinned()).isTrue();
    assertThat(lesson(source, second.getId()).assignedRoom().id()).isEqualTo(room.id());
    assertThat(roomsOnSheets(source)).hasSize(2).containsOnly(room.id());
    given().get("/api/timetables/" + source + "/violations").then().statusCode(200);

    String id = start(source, datasetId).then().statusCode(202).extract().path("id");
    UUID run = UUID.fromString(id);
    waitUntilSolved(run);

    assertThat(service.solution(run).orElseThrow().getLessons())
        .noneMatch(lesson -> lesson.getRoom() != null && lesson.getRoom().id().equals(room.id()));
    assertThat(lesson(run, first.getId()).isPinned()).isFalse();
  }

  @Test
  void a_run_that_is_solving_when_a_room_is_closed_ends_solved_with_its_own_rooms() {
    String id =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("datasetId", datasetId, "timeLimitSeconds", 60))
            .post("/api/timetables")
            .then()
            .statusCode(202)
            .extract()
            .path("id");
    Room room = first.getCandidateRooms().getFirst();
    correct(room, room.type().name(), room.capacity(), true);
    given().get("/api/timetables/" + id).then().body("status", equalTo("SOLVING"));
    assertThat(service.solution(UUID.fromString(id)).orElseThrow().getRooms())
        .as("the rooms the run started with")
        .noneMatch(Room::closed);

    given().post("/api/timetables/" + id + "/stop").then().statusCode(200);
    assertThatCode(() -> waitUntilSolved(UUID.fromString(id))).doesNotThrowAnyException();
  }

  @Test
  void a_corrected_room_shows_its_new_seats_and_type_on_the_sheet_without_a_restart()
      throws Exception {
    Room room = first.getCandidateRooms().getFirst();
    UUID id = solved(placedIn(room));
    roomSheet(id, room)
        .body("[0].room.type", equalTo(room.type().name()))
        .body("[0].room.capacity", equalTo(room.capacity()));

    correct(room, "SEMINAR_ROOM", 7, false);

    roomSheet(id, room)
        .body("[0].room.type", equalTo("SEMINAR_ROOM"))
        .body("[0].room.capacity", equalTo(7))
        .body("[0].entries", hasSize(2));
  }

  @Test
  void a_class_of_the_department_labs_loses_a_room_that_is_no_lab_any_more() {
    UUID id = solved("[]");
    Room lab =
        rooms.rooms().stream().filter(room -> room.id().equals("408 ТВ")).findFirst().orElseThrow();
    List<String> classes =
        service.assignments(id).orElseThrow().getLessons().stream()
            // "Зала на СИТ" stands for every lab of the department.
            .filter(l -> l.getSpec().allowedRoomIds().containsAll(Set.of("408 ТВ", "201 ТВ")))
            .filter(l -> l.getCandidateRooms().contains(lab))
            .map(Lesson::getId)
            .toList();
    assertThat(classes).isNotEmpty();

    correct(lab, "SEMINAR_ROOM", lab.capacity(), false);

    assertThat(service.assignments(id).orElseThrow().getLessons())
        .filteredOn(l -> classes.contains(l.getId()))
        .hasSameSizeAs(classes)
        .allSatisfy(
            l -> assertThat(l.getCandidateRooms()).extracting(Room::id).doesNotContain("408 ТВ"));
  }

  private static ValidatableResponse roomSheet(UUID id, Room room) {
    return given()
        .queryParam("room", room.id())
        .get("/api/timetables/" + id + "/room-sheets")
        .then()
        .statusCode(200)
        .body("", hasSize(1));
  }

  /** The room of every placed class on the sheets. */
  private static List<String> roomsOnSheets(UUID id) {
    return given()
        .get("/api/timetables/" + id + "/sheets")
        .then()
        .statusCode(200)
        .extract()
        .jsonPath()
        .getList("entries.flatten().unique { it.lessonId }.room");
  }

  private static void correct(Room room, String type, int seats, boolean closed) {
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "type",
                type,
                "capacity",
                seats,
                "hasProjector",
                room.hasProjector(),
                "hasPc",
                room.hasPc(),
                "closed",
                closed))
        .put("/api/rooms/{roomId}", room.id())
        .then()
        .statusCode(200);
  }

  /** Both classes in this room, at different times. */
  private String placedIn(Room room) throws JsonProcessingException {
    List<Assignment> both = new ArrayList<>();
    for (Lesson lesson : List.of(first, second)) {
      var slot = lesson.getCandidateTimeslots().get(both.size());
      both.add(new Assignment(lesson.getId(), slot.day(), slot.startHour(), room.id()));
    }
    return mapper.writeValueAsString(both);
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

  /** The field {@code pinned} of each class on the sheets; null when the answer leaves it out. */
  private static Map<String, Object> pinnedByClass(UUID id) {
    List<List<Map<String, Object>>> sheets =
        given()
            .get("/api/timetables/" + id + "/sheets")
            .then()
            .statusCode(200)
            .extract()
            .path("entries");
    Map<String, Object> pinned = new HashMap<>();
    for (Map<String, Object> entry : sheets.stream().flatMap(List::stream).toList()) {
      assertThat(entry.containsKey("pinned")).isEqualTo(entry.get("pinned") != null);
      pinned.put((String) entry.get("lessonId"), entry.get("pinned"));
    }
    return pinned;
  }

  private static Collection<Object> pinnedOnSheets(UUID id) {
    return pinnedByClass(id).values();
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
