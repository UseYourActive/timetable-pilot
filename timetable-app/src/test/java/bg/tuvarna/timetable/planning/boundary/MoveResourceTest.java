package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.export.control.ExportFileStore;
import bg.tuvarna.timetable.export.entity.ExportFile;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.OutboxEvent;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

/** Moving one class by hand through the API (F2, F15): score, rule changes, preview, versions. */
@QuarkusTest
@Tag("component")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class MoveResourceTest {

  private static final String TEACHER_CONFLICT = "Конфликт на преподавател";

  @Inject TimetableStore store;
  @Inject TimetableService service;
  @Inject ObjectMapper mapper;
  @Inject ExportFileStore exportFiles;
  @Inject CalendarStore calendar;
  @Inject EntityManager entityManager;

  private UUID datasetId;
  private Lesson first;
  private Lesson second;
  private String roomA;
  private String roomB;
  private String otherRoomB;
  private Timeslot slotA;
  private Timeslot slotB;
  private String solutionJson;

  /** Imports the sample once and picks two classes of one teacher, placed on different days. */
  @BeforeEach
  void sample() throws Exception {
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
    UUID empty = solved("[]");
    Timetable timetable = service.solution(empty).orElseThrow();
    pickTwoClassesOfOneTeacher(timetable);
    solutionJson =
        mapper.writeValueAsString(
            List.of(assignment(first, slotA, roomA), assignment(second, slotB, roomB)));
  }

  /**
   * Two classes of one teacher in overlapping weeks: the first at a start time the second may also
   * take, the second on another day, each in a room it accepts.
   */
  private void pickTwoClassesOfOneTeacher(Timetable timetable) {
    for (Lesson a : timetable.getLessons()) {
      for (Lesson b : timetable.getLessons()) {
        if (a == b
            || !a.getTeacher().id().equals(b.getTeacher().id())
            || !a.getWeeks().overlaps(b.getWeeks())) {
          continue;
        }
        for (Timeslot shared : a.getCandidateTimeslots()) {
          if (!b.getCandidateTimeslots().contains(shared)) {
            continue;
          }
          Timeslot other =
              b.getCandidateTimeslots().stream()
                  .filter(slot -> slot.day() != shared.day())
                  .findFirst()
                  .orElse(null);
          if (other != null && b.getCandidateRooms().size() > 1) {
            first = a;
            second = b;
            slotA = shared;
            slotB = other;
            roomA = a.getCandidateRooms().get(0).id();
            roomB = b.getCandidateRooms().get(0).id();
            otherRoomB = b.getCandidateRooms().get(1).id();
            return;
          }
        }
      }
    }
    throw new AssertionError("no two classes of one teacher in the sample");
  }

  private static Map<String, Object> assignment(Lesson lesson, Timeslot slot, String room) {
    return Map.of(
        "lessonId",
        lesson.getId(),
        "day",
        slot.day().name(),
        "startHour",
        slot.startHour(),
        "roomId",
        room);
  }

  @Test
  void moving_a_class_into_a_conflict_reports_that_conflict_and_the_new_score() {
    UUID id = solved(solutionJson);

    JsonPath result =
        move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 0, true))
            .then()
            .statusCode(200)
            .body("saved", equalTo(false))
            .body("version", equalTo(0))
            .body("score", notNullValue())
            .body("feasible", equalTo(false))
            .body("violations.constraint", hasItem(TEACHER_CONFLICT))
            .extract()
            .jsonPath();

    assertThat(result.getInt("hardScore")).isNegative();
    Map<String, Object> conflict =
        result.getMap("changes.find { it.constraint == '" + TEACHER_CONFLICT + "' }");
    assertThat(conflict)
        .containsEntry("worse", true)
        .containsEntry("hard", true)
        .containsEntry("matchesBefore", 0)
        .containsEntry("matches", 1)
        .containsEntry("rule", "R10");
    assertThat((List<?>) conflict.get("examples")).isNotEmpty();
    assertThat(result.getBoolean("changes[0].worse")).isTrue();
  }

  @Test
  void a_preview_leaves_the_stored_timetable_unchanged() {
    UUID id = solved(solutionJson);
    String scoreBefore = given().get(url(id)).then().extract().path("score");

    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 0, true))
        .then()
        .statusCode(200);

    assertUnchanged(id);
    given().get(url(id)).then().body("version", equalTo(0)).body("score", equalTo(scoreBefore));
    given()
        .get(url(id) + "/violations")
        .then()
        .statusCode(200)
        .body("constraint", not(hasItem(TEACHER_CONFLICT)));
  }

  @Test
  void a_saved_move_is_stored_and_raises_the_version() {
    UUID id = solved(solutionJson);

    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 0, false))
        .then()
        .statusCode(200)
        .body("saved", equalTo(true))
        .body("version", equalTo(1));

    String score =
        move(id, body(second.getId(), null, null, otherRoomB, 1, false))
            .then()
            .statusCode(200)
            .body("version", equalTo(2))
            .extract()
            .path("score");

    Lesson moved = lesson(id, second.getId());
    assertThat(moved.slot()).isEqualTo(slotA);
    assertThat(moved.assignedRoom().id()).isEqualTo(otherRoomB);
    assertThat(lesson(id, first.getId()).slot()).isEqualTo(slotA);
    given().get(url(id)).then().body("version", equalTo(2)).body("score", equalTo(score));
    given().get(url(id) + "/violations").then().body("constraint", hasItem(TEACHER_CONFLICT));
  }

  @Test
  void the_export_shows_a_moved_class_at_its_new_place_before_the_export_service_has_run()
      throws Exception {
    UUID id = solved(solutionJson);
    String before = export(id);
    exportFiles.save(html(id, before));
    markEventsHandled(id);
    // The same classes, with the second one planned where it will be moved to.
    UUID expected =
        solved(
            mapper.writeValueAsString(
                List.of(assignment(first, slotA, roomA), assignment(second, slotA, otherRoomB))));

    move(id, body(second.getId(), day(slotA), slotA.startHour(), otherRoomB, 0, false))
        .then()
        .statusCode(200);

    assertThat(export(id)).isNotEqualTo(before).isEqualTo(export(expected));

    // An export that was running during the move may store the old classes once more.
    exportFiles.save(html(id, before));
    assertThat(export(id)).isEqualTo(export(expected));

    // Once the export service has handled the event of the move, its file is served again.
    exportFiles.save(html(id, "<p>new file</p>"));
    markEventsHandled(id);
    assertThat(export(id)).isEqualTo("<p>new file</p>");
  }

  @Test
  void after_a_new_non_teaching_day_the_old_export_file_is_not_served() {
    UUID id = solved(solutionJson);
    exportFiles.save(html(id, "<p>old file</p>"));
    markEventsHandled(id);
    assertThat(export(id)).isEqualTo("<p>old file</p>");
    AcademicCalendar before = calendar.calendar();
    try {
      calendar.replace(List.of(NonTeachingDay.of("Ректорски ден", LocalDate.of(2026, 9, 9), null)));
      assertThat(export(id)).startsWith("<!DOCTYPE html>");

      // Once the export service has handled the event of the change, its file is served again.
      exportFiles.save(html(id, "<p>new file</p>"));
      markEventsHandled(id);
      assertThat(export(id)).isEqualTo("<p>new file</p>");
    } finally {
      calendar.replace(before.days());
    }
  }

  @Test
  void only_a_saved_move_writes_an_event() {
    UUID id = solved(solutionJson);
    assertThat(store.events(id)).hasSize(1);

    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 0, true))
        .then()
        .statusCode(200);
    move(id, body("no-such-class", "MONDAY", 1, null, 0, false)).then().statusCode(400);
    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 7, false))
        .then()
        .statusCode(409);
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("lessonIds", List.of(first.getId()), "pinned", true, "version", 0))
        .post(url(id) + "/pins")
        .then()
        .statusCode(200);
    assertThat(store.events(id)).hasSize(1);

    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 1, false))
        .then()
        .statusCode(200);
    assertThat(store.events(id))
        .hasSize(2)
        .allSatisfy(event -> assertThat(event.type()).isEqualTo(OutboxEvent.PLANNING_FINISHED));

    given().post(url(id) + "/publish").then().statusCode(200);
    move(id, body(second.getId(), day(slotB), slotB.startHour(), null, 2, false))
        .then()
        .statusCode(409);
    assertThat(store.events(id)).hasSize(2);
  }

  @Test
  void placing_a_missing_class_by_hand_lowers_the_unplaced_classes_by_one() throws Exception {
    int lessons = service.solution(solved("[]")).orElseThrow().getLessons().size();
    UUID id = UUID.randomUUID();
    TimetableRun run = run(id);
    store.create(run);
    store.finish(
        id,
        RunStatus.SOLVED,
        run.createdAt().plusSeconds(1),
        "0hard/0soft",
        mapper.writeValueAsString(List.of(assignment(first, slotA, roomA))),
        null,
        null,
        lessons - 1);
    given()
        .get(url(id))
        .then()
        .body("unassigned", equalTo(lessons - 1))
        .body("feasible", equalTo(false));

    Map<String, Object> place = body(second.getId(), day(slotB), slotB.startHour(), roomB, 0, true);
    move(id, place).then().statusCode(200);
    given().get(url(id)).then().body("unassigned", equalTo(lessons - 1));

    place.put("preview", false);
    move(id, place).then().statusCode(200).body("feasible", equalTo(false));
    given()
        .get(url(id))
        .then()
        .body("unassigned", equalTo(lessons - 2))
        .body("feasible", equalTo(false));

    // Moving a class that already has a place changes nothing in the number.
    move(id, body(second.getId(), null, null, otherRoomB, 1, false)).then().statusCode(200);
    given().get(url(id)).then().body("unassigned", equalTo(lessons - 2));
  }

  @Test
  void two_people_editing_the_same_class_the_second_gets_409() {
    UUID id = solved(solutionJson);
    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 0, false))
        .then()
        .statusCode(200);

    move(id, body(second.getId(), day(slotB), slotB.startHour(), null, 0, false))
        .then()
        .statusCode(409)
        .body("status", equalTo(409))
        .body("detail", containsString("променен от друг потребител"));
    move(id, body(second.getId(), day(slotB), slotB.startHour(), null, 0, true))
        .then()
        .statusCode(409);

    assertThat(lesson(id, second.getId()).slot()).isEqualTo(slotA);
    given().get(url(id)).then().body("version", equalTo(1));
  }

  @Test
  void a_published_timetable_can_be_previewed_but_not_changed() {
    UUID id = solved(solutionJson);
    given().post(url(id) + "/publish").then().statusCode(200);

    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 0, true))
        .then()
        .statusCode(200);
    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 0, false))
        .then()
        .statusCode(409)
        .body("detail", containsString("публикуван"));

    assertUnchanged(id);
  }

  @Test
  void a_run_that_is_still_solving_cannot_be_changed() {
    UUID id = UUID.randomUUID();
    store.create(run(id));

    move(id, body(second.getId(), day(slotA), slotA.startHour(), null, 0, true))
        .then()
        .statusCode(409)
        .body("detail", containsString("не е завършен успешно"));
  }

  @Test
  void an_unknown_class_room_or_start_time_is_400_with_the_reason() {
    UUID id = solved(solutionJson);

    move(id, body("no-such-class", "MONDAY", 1, null, 0, true))
        .then()
        .statusCode(400)
        .body("detail", containsString("Няма занятие no-such-class"));
    move(id, body(first.getId(), null, null, "no-such-room", 0, true))
        .then()
        .statusCode(400)
        .body("detail", containsString("Няма зала no-such-room"));
    move(id, body(first.getId(), "MONDAY", 99, null, 0, true))
        .then()
        .statusCode(400)
        .body("detail", containsString("Няма начален час 99"));
    move(id, body(first.getId(), "FUNDAY", 1, null, 0, true))
        .then()
        .statusCode(400)
        .body("detail", containsString("Няма ден FUNDAY"));
    move(id, body(first.getId(), "MONDAY", null, null, 0, true))
        .then()
        .statusCode(400)
        .body("detail", containsString("заедно"));
    move(id, body(first.getId(), null, null, null, 0, true))
        .then()
        .statusCode(400)
        .body("detail", containsString("Посочете"));

    assertUnchanged(id);
  }

  @Test
  void an_unknown_timetable_is_404() {
    move(UUID.randomUUID(), body(first.getId(), "MONDAY", 1, null, 0, true)).then().statusCode(404);
  }

  @Test
  void the_rooms_of_a_class_are_its_candidates_and_a_free_one_is_accepted_by_a_preview() {
    UUID id = solved(solutionJson);
    List<String> candidates =
        second.getCandidateRooms().stream().map(room -> room.id()).sorted().toList();

    JsonPath rooms = rooms(id, second.getId(), slotB).then().statusCode(200).extract().jsonPath();

    // The only other class is on another day, so every room is free, the one of the class too.
    assertThat(rooms.getList("id", String.class)).isEqualTo(candidates);
    assertThat(rooms.getList("free", Boolean.class)).containsOnly(true);
    assertThat(rooms.getList("type", String.class)).doesNotContainNull();
    assertThat(rooms.getList("capacity", Integer.class)).allMatch(seats -> seats > 0);
    move(id, body(second.getId(), null, null, otherRoomB, 0, true)).then().statusCode(200);
    assertUnchanged(id);
  }

  @Test
  void a_room_that_a_second_class_has_at_that_time_is_not_free_and_comes_last() throws Exception {
    // Two classes that may use the same room, which is not shared, and may start at the same time.
    Timetable timetable = service.solution(solved("[]")).orElseThrow();
    for (Lesson a : timetable.getLessons()) {
      for (Lesson b : timetable.getLessons()) {
        Room common =
            a.getCandidateRooms().stream()
                .filter(room -> !room.isShared() && b.getCandidateRooms().contains(room))
                .findFirst()
                .orElse(null);
        if (a == b
            || common == null
            || b.getCandidateRooms().size() < 2
            || a.getHours() != b.getHours()
            || !a.getWeeks().overlaps(b.getWeeks())
            || a.getCandidateTimeslots().getFirst().isDated()
            || b.getCandidateTimeslots().getFirst().isDated()) {
          continue;
        }
        Timeslot slot = a.getCandidateTimeslots().getFirst();
        UUID id = solved(mapper.writeValueAsString(List.of(assignment(a, slot, common.id()))));

        JsonPath rooms = rooms(id, b.getId(), slot).then().statusCode(200).extract().jsonPath();

        assertThat(rooms.getList("findAll { !it.free }.id", String.class))
            .containsExactly(common.id());
        assertThat(rooms.getString("[-1].id")).isEqualTo(common.id());
        return;
      }
    }
    throw new AssertionError("no two classes of the sample may use the same room");
  }

  @Test
  void the_rooms_of_a_class_are_400_with_the_reason_for_a_wrong_question() {
    UUID id = solved(solutionJson);
    String lesson = first.getId();

    assertRoomsRefused(
        id, Map.of("lessonId", "no/such", "day", "MONDAY", "startHour", 1), "Няма занятие no/such");
    assertRoomsRefused(
        id, Map.of("lessonId", lesson, "day", "FUNDAY", "startHour", 1), "Няма ден FUNDAY");
    assertRoomsRefused(
        id, Map.of("lessonId", lesson, "day", "MONDAY", "startHour", 99), "Няма начален час 99");
    assertRoomsRefused(id, Map.of("day", "MONDAY", "startHour", 1), "Посочете");
    assertRoomsRefused(id, Map.of("lessonId", lesson, "startHour", 1), "Посочете");
    assertRoomsRefused(id, Map.of("lessonId", lesson, "day", "MONDAY"), "Посочете");
  }

  @Test
  void the_rooms_of_a_class_are_404_for_an_unknown_timetable_and_409_while_solving() {
    rooms(UUID.randomUUID(), first.getId(), slotA).then().statusCode(404);

    UUID solving = UUID.randomUUID();
    store.create(run(solving));
    rooms(solving, first.getId(), slotA)
        .then()
        .statusCode(409)
        .body("detail", containsString("не е завършен успешно"));
  }

  private static io.restassured.response.Response rooms(UUID id, String lessonId, Timeslot slot) {
    return given()
        .queryParam("lessonId", lessonId)
        .queryParam("day", day(slot))
        .queryParam("startHour", slot.startHour())
        .get(url(id) + "/lesson-rooms");
  }

  private static void assertRoomsRefused(UUID id, Map<String, ?> question, String reason) {
    given()
        .queryParams(question)
        .get(url(id) + "/lesson-rooms")
        .then()
        .statusCode(400)
        .body("detail", containsString(reason));
  }

  private static String export(UUID id) {
    return given().get(url(id) + "/export").then().statusCode(200).extract().asString();
  }

  private static ExportFile html(UUID id, String content) {
    return new ExportFile(
        id, ExportFile.HTML, "text/html", content, OffsetDateTime.now(ZoneOffset.UTC));
  }

  /** What the export service does after it has stored the files. */
  private void markEventsHandled(UUID id) {
    QuarkusTransaction.requiringNew()
        .run(() ->
            entityManager
                .createNativeQuery(
                    "update outbox_event set state = 'HANDLED', handled_at = now()"
                        + " where timetable_id = :id")
                .setParameter("id", id)
                .executeUpdate());
  }

  private static String day(Timeslot slot) {
    return slot.day().name();
  }

  private void assertUnchanged(UUID id) {
    try {
      assertThat(mapper.readTree(store.solutionJson(id).orElseThrow()))
          .isEqualTo(mapper.readTree(solutionJson));
    } catch (java.io.IOException e) {
      throw new java.io.UncheckedIOException(e);
    }
  }

  private Lesson lesson(UUID id, String lessonId) {
    return service.solution(id).orElseThrow().getLessons().stream()
        .filter(lesson -> lesson.getId().equals(lessonId))
        .findFirst()
        .orElseThrow();
  }

  private static Map<String, Object> body(
      String lessonId, String day, Integer startHour, String roomId, int version, boolean preview) {
    Map<String, Object> body = new HashMap<>();
    body.put("lessonId", lessonId);
    if (day != null) {
      body.put("day", day);
    }
    if (startHour != null) {
      body.put("startHour", startHour);
    }
    if (roomId != null) {
      body.put("roomId", roomId);
    }
    body.put("version", version);
    body.put("preview", preview);
    return body;
  }

  private static io.restassured.response.Response move(UUID id, Map<String, Object> body) {
    return given().contentType(ContentType.JSON).body(body).post(url(id) + "/moves");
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

  private static String url(UUID id) {
    return "/api/timetables/" + id;
  }
}
