package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.SimultaneousSaves;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * Moving one exam by hand through the API (F2, F8, F15): score, rule changes, refusals, versions,
 * events and roles. The schedules are stored without solving, on the synthetic session.
 */
@QuarkusTest
@Tag("component")
@TestSecurity(user = "maria", roles = "staff")
class ExamMoveResourceTest {

  private static final String SCHEDULES = "/api/exam-schedules/";

  @Inject ExamStore store;
  @Inject RoomCatalog catalog;
  @Inject CalendarStore calendar;
  @Inject EntityManager entityManager;

  private List<String> halls;
  private List<String> labs;
  private String seminarRoom;

  /** Where each exam of the synthetic session starts: no hard rule is broken. */
  private Map<String, Map<String, Object>> places;

  @BeforeEach
  void placeEveryExam() {
    halls = rooms(RoomType.LECTURE_HALL, 60);
    labs = rooms(RoomType.COMPUTER_LAB, 30);
    seminarRoom = rooms(RoomType.SEMINAR_ROOM, 30).getFirst();
    places = new HashMap<>();
    place("sit2-networks", "2027-01-27", "08:00", "517 Е");
    place("sit2-math", "2027-02-02", "08:00", halls.get(0));
    place("sit2-english-1", "2027-02-05", "08:00", seminarRoom);
    place("sit2-english-2", "2027-02-05", "13:30", seminarRoom);
    place("sit2-oop-1", "2027-02-08", "08:00", labs.get(0));
    place("sit2-oop-2", "2027-02-08", "08:00", labs.get(1));
    place("sit2-db", "2027-02-11", "08:00", halls.get(0));
    place("kst3-os", "2027-01-26", "08:00", halls.get(0));
    place("kst3-algorithms", "2027-02-03", "08:00", halls.get(0));
    place("kst3-microprocessors", "2027-02-09", "08:00", seminarRoom);
    place("kst3-graphics", "2027-02-12", "08:00", "301 ТВ");
  }

  private List<String> rooms(RoomType type, int seats) {
    return catalog.rooms().stream()
        .filter(room -> room.type() == type && room.capacity() >= seats && !room.isShared())
        .map(Room::id)
        .filter(id -> !id.equals("517 Е"))
        .sorted()
        .toList();
  }

  private void place(String exam, String date, String start, String room) {
    places.put(exam, Map.of("examId", exam, "date", date, "start", start, "roomId", room));
  }

  private static ObjectNode document() throws Exception {
    return (ObjectNode) Fixtures.mapper().readTree(ExamSchedulesResourceTest.synthetic());
  }

  private static ObjectNode exam(ObjectNode document, String id) {
    for (JsonNode exam : document.withArray("exams")) {
      if (exam.required("id").asText().equals(id)) {
        return (ObjectNode) exam;
      }
    }
    throw new AssertionError("no exam " + id);
  }

  private UUID solved() throws Exception {
    return solved(document());
  }

  /** A solved draft of this session with the exams at {@link #places}. */
  private UUID solved(ObjectNode document) throws Exception {
    UUID id = started(document);
    String placements = Fixtures.mapper().writeValueAsString(places.values());
    store.finish(
        id,
        RunStatus.SOLVED,
        OffsetDateTime.now(),
        "0hard/0soft",
        placements,
        null,
        11 - places.size());
    return id;
  }

  private UUID started(ObjectNode document) {
    UUID session = UUID.randomUUID();
    OffsetDateTime at = OffsetDateTime.now();
    store.saveSession(
        new ExamStore.StoredSession(session, "Преместване", at, 11, document.toString()));
    UUID id = UUID.randomUUID();
    store.create(ExamRun.started(id, session, at, 1, 11));
    return id;
  }

  private static Response move(UUID id, Map<String, Object> body) {
    return given().contentType(ContentType.JSON).body(body).post(SCHEDULES + id + "/moves");
  }

  private static Map<String, Object> time(String exam, String date, String start, int version) {
    return new HashMap<>(Map.of("examId", exam, "date", date, "start", start, "version", version));
  }

  private static Map<String, Object> room(String exam, String room, int version) {
    return new HashMap<>(Map.of("examId", exam, "roomId", room, "version", version));
  }

  private static Map<String, Object> with(Map<String, Object> body, String key, Object value) {
    Map<String, Object> copy = new HashMap<>(body);
    copy.put(key, value);
    return copy;
  }

  /** Every exam of the schedule by its id, as the API shows it. */
  private static Map<String, Map<String, Object>> exams(UUID id) {
    List<Map<String, Object>> exams =
        given().get(SCHEDULES + id + "/exams").then().statusCode(200).extract().path("$");
    return exams.stream().collect(Collectors.toMap(e -> (String) e.get("id"), e -> e));
  }

  private static List<String> changed(
      Map<String, Map<String, Object>> before, Map<String, Map<String, Object>> after) {
    assertThat(after.keySet()).isEqualTo(before.keySet());
    return before.keySet().stream()
        .filter(id -> !before.get(id).equals(after.get(id)))
        .sorted()
        .toList();
  }

  private static JsonPath status(UUID id) {
    return given().get(SCHEDULES + id).then().statusCode(200).extract().jsonPath();
  }

  /** Refused with 400 and these words, for a preview and for a save, and nothing is stored. */
  private void refused(UUID id, Map<String, Object> body, String... named) {
    var before = exams(id);
    String statusBefore = given().get(SCHEDULES + id).asString();
    int events = store.eventTypes(id).size();
    for (boolean preview : new boolean[] {true, false}) {
      String detail =
          move(id, with(body, "preview", preview)).then().statusCode(400).extract().path("detail");
      assertThat(detail).contains(named).containsPattern("[а-я]{3}");
    }
    assertThat(exams(id)).isEqualTo(before);
    assertThat(given().get(SCHEDULES + id).asString()).isEqualTo(statusBefore);
    assertThat(store.eventTypes(id)).hasSize(events);
  }

  // ---------------------------------------------------------------- move and preview

  @Test
  void a_saved_move_changes_exactly_that_exam_and_the_version() throws Exception {
    UUID id = solved();
    var before = exams(id);
    assertThat(status(id).getInt("version")).isZero();

    String score =
        move(id, time("sit2-db", "2027-02-12", "13:30", 0))
            .then()
            .statusCode(200)
            .body("saved", equalTo(true))
            .body("version", equalTo(1))
            .extract()
            .path("score");

    var timeMoved = exams(id);
    assertThat(changed(before, timeMoved)).containsExactly("sit2-db");
    assertThat(timeMoved.get("sit2-db"))
        .containsEntry("date", "2027-02-12")
        .containsEntry("start", "13:30")
        .containsEntry("room", halls.get(0));
    assertThat(status(id).getInt("version")).isEqualTo(1);
    assertThat(status(id).getString("score")).isEqualTo(score);

    move(id, room("sit2-db", halls.get(1), 1)).then().statusCode(200).body("version", equalTo(2));

    var roomMoved = exams(id);
    assertThat(changed(timeMoved, roomMoved)).containsExactly("sit2-db");
    assertThat(roomMoved.get("sit2-db"))
        .containsEntry("date", "2027-02-12")
        .containsEntry("start", "13:30")
        .containsEntry("room", halls.get(1));
  }

  @Test
  void a_new_time_moves_the_sitting_and_a_new_room_only_the_named_exam() throws Exception {
    UUID id = solved();
    var before = exams(id);

    move(id, with(time("sit2-oop-1", "2027-02-08", "13:30", 0), "roomId", labs.get(2)))
        .then()
        .statusCode(200);

    var after = exams(id);
    assertThat(changed(before, after)).containsExactly("sit2-oop-1", "sit2-oop-2");
    assertThat(after.get("sit2-oop-1")).containsEntry("room", labs.get(2));
    assertThat(after.get("sit2-oop-2"))
        .containsEntry("start", "13:30")
        .containsEntry("room", labs.get(1));

    move(id, room("sit2-oop-2", labs.get(3), 1)).then().statusCode(200);
    assertThat(changed(after, exams(id))).containsExactly("sit2-oop-2");
  }

  @Test
  void an_unplaced_exam_of_the_sitting_stays_unplaced_until_it_is_placed_itself() throws Exception {
    places.remove("sit2-oop-2");
    UUID id = solved();
    assertThat(status(id).getInt("unassigned")).isEqualTo(1);

    move(id, time("sit2-oop-1", "2027-02-08", "13:30", 0)).then().statusCode(200);
    assertThat(exams(id).get("sit2-oop-2"))
        .containsEntry("date", null)
        .containsEntry("start", null)
        .containsEntry("room", null);

    refused(id, time("sit2-oop-2", "2027-02-08", "13:30", 1), "sit2-oop-2", "зала");
    refused(id, room("sit2-oop-2", labs.get(1), 1), "sit2-oop-2", "дата");

    move(id, with(time("sit2-oop-2", "2027-02-08", "13:30", 1), "roomId", labs.get(1)))
        .then()
        .statusCode(200)
        .body("feasible", equalTo(true));
    assertThat(status(id).getInt("unassigned")).isZero();
    assertThat(status(id).getBoolean("feasible")).isTrue();
    assertThat(exams(id).get("sit2-oop-2"))
        .containsEntry("date", "2027-02-08")
        .containsEntry("room", labs.get(1));
  }

  @Test
  void a_move_to_the_day_of_another_exam_of_the_group_is_reported_and_not_refused()
      throws Exception {
    UUID id = solved();

    JsonPath result =
        move(id, time("sit2-db", "2027-02-02", "13:30", 0))
            .then()
            .statusCode(200)
            .body("feasible", equalTo(false))
            .extract()
            .jsonPath();

    assertThat(result.getString("scoreBefore")).startsWith("0hard/");
    assertThat(result.getInt("hardScore")).isNegative();
    assertThat(result.getString("score")).startsWith(result.getInt("hardScore") + "hard/");
    Map<String, Object> sameDay = result.getMap("changes.find { it.rule == 'E2' }");
    assertThat(sameDay)
        .containsEntry("worse", true)
        .containsEntry("hard", true)
        .containsEntry("reward", false)
        .containsEntry("matchesBefore", 0)
        .containsEntry("matches", 1);
    List<Boolean> better = result.getList("changes.worse", Boolean.class);
    assertThat(better).as("worse ones first").isSortedAccordingTo(Comparator.reverseOrder());
    assertThat(result.getList("violations.rule", String.class)).contains("E2");
  }

  @Test
  void leaving_a_preferred_time_is_a_reward_that_gets_worse() throws Exception {
    UUID id = solved();

    Map<String, Object> preferred =
        move(id, with(time("kst3-os", "2027-01-28", "08:00", 0), "preview", true))
            .then()
            .statusCode(200)
            .extract()
            .jsonPath()
            .getMap("changes.find { it.rule == 'E12' }");

    assertThat(preferred).containsEntry("reward", true).containsEntry("worse", true);
    assertThat((Integer) preferred.get("matches"))
        .isLessThan((Integer) preferred.get("matchesBefore"));
  }

  @Test
  void a_preview_stores_nothing() throws Exception {
    UUID id = solved();
    var before = exams(id);
    String statusBefore = given().get(SCHEDULES + id).asString();

    move(id, with(time("sit2-db", "2027-02-02", "13:30", 0), "preview", true))
        .then()
        .statusCode(200)
        .body("saved", equalTo(false))
        .body("version", equalTo(0));

    assertThat(exams(id)).isEqualTo(before);
    assertThat(given().get(SCHEDULES + id).asString()).isEqualTo(statusBefore);
    assertThat(store.eventTypes(id)).hasSize(1);
  }

  // ---------------------------------------------------------------- refusals

  @Test
  void a_move_the_exam_may_not_make_is_400_with_the_reason() throws Exception {
    ObjectNode document = document();
    ((ArrayNode) document.required("session").required("startTimes")).add("18:00");
    UUID id = solved(document);

    refused(id, time("no-such", "2027-02-02", "08:00", 0), "no-such");
    refused(id, room("sit2-db", "no-room", 0), "no-room");
    refused(id, Map.of("examId", "sit2-db", "date", "2027-02-02", "version", 0), "заедно");
    refused(id, Map.of("examId", "sit2-db", "start", "08:00", "version", 0), "заедно");
    refused(id, Map.of("examId", "sit2-db", "version", 0), "Посочете");
    refused(id, time("sit2-db", "2027-02-06", "08:00", 0), "06.02.2027 г.");
    refused(id, time("sit2-db", "2027-02-02", "09:00", 0), "09:00");
    refused(id, time("sit2-oop-1", "2027-02-02", "18:00", 0), "20:00");
    refused(id, room("sit2-db", labs.get(0), 0), labs.get(0));
    refused(id, time("sit2-db", "2027-02-11", "08:00", 0), "няма промяна");
    refused(id, room("sit2-db", halls.get(0), 0), "няма промяна");
  }

  @Test
  void a_new_date_that_became_non_teaching_is_400_but_not_the_present_one() throws Exception {
    UUID id = solved();
    AcademicCalendar before = calendar.calendar();
    try {
      calendar.replace(
          List.of(
              NonTeachingDay.of("Ректорски ден", LocalDate.of(2027, 2, 10), null),
              NonTeachingDay.of("Ремонт", LocalDate.of(2027, 2, 11), null)));

      refused(id, time("sit2-db", "2027-02-10", "08:00", 0), "10.02.2027 г.");
      move(id, time("sit2-db", "2027-02-11", "13:30", 0)).then().statusCode(200);
      move(id, room("sit2-db", halls.get(1), 1)).then().statusCode(200);
    } finally {
      calendar.replace(before.days());
    }
  }

  @Test
  void an_agreed_slot_is_400_and_names_E10() throws Exception {
    UUID withRoom = solved();
    refused(withRoom, time("sit2-networks", "2027-01-28", "08:00", 0), "E10");
    refused(withRoom, room("sit2-networks", halls.get(1), 0), "E10");

    ObjectNode document = document();
    ((ObjectNode) exam(document, "sit2-networks").required("fixed")).remove("room");
    exam(document, "sit2-oop-2").putObject("fixed").put("date", "2027-02-08").put("start", "08:00");
    UUID withoutRoom = solved(document);
    refused(withoutRoom, time("sit2-networks", "2027-01-28", "08:00", 0), "E10");
    refused(withoutRoom, time("sit2-oop-1", "2027-02-09", "08:00", 0), "sit2-oop-2", "E10");
    move(withoutRoom, room("sit2-networks", halls.get(1), 0)).then().statusCode(200);
    assertThat(exams(withoutRoom).get("sit2-networks"))
        .containsEntry("date", "2027-01-27")
        .containsEntry("start", "08:00")
        .containsEntry("room", halls.get(1));
  }

  @Test
  void only_a_solved_draft_at_the_stored_version_can_be_moved() throws Exception {
    UUID solving = started(document());
    conflict(solving, 0, "не е завършен");
    UUID failed = started(document());
    store.finish(failed, RunStatus.FAILED, OffsetDateTime.now(), null, null, "грешка", 11);
    conflict(failed, 0, "не е завършен");

    UUID id = solved();
    conflict(id, 1, "версия 1, текуща 0");
    store.transition(id, Publication.Action.PUBLISH, "maria", OffsetDateTime.now());
    conflict(id, 0, "публикуван");
    store.transition(id, Publication.Action.CANCEL, "maria", OffsetDateTime.now());
    conflict(id, 0, "отменен");
    assertThat(store.eventTypes(id)).hasSize(1);
    assertThat(store.find(id).orElseThrow().version()).isZero();
  }

  private static void conflict(UUID id, int version, String why) {
    for (boolean preview : new boolean[] {true, false}) {
      move(id, with(time("sit2-db", "2027-02-12", "13:30", version), "preview", preview))
          .then()
          .statusCode(409)
          .body("detail", containsString("Изпитният график"))
          .body("detail", containsString(why));
    }
  }

  @Test
  void an_unknown_schedule_is_404() {
    move(UUID.randomUUID(), time("sit2-db", "2027-02-12", "13:30", 0)).then().statusCode(404);
  }

  @Test
  @TestSecurity
  void a_visitor_gets_401() {
    move(UUID.randomUUID(), time("sit2-db", "2027-02-12", "13:30", 0)).then().statusCode(401);
  }

  @Test
  @TestSecurity(user = "petar", roles = "student")
  void a_login_without_a_staff_role_gets_403() {
    move(UUID.randomUUID(), time("sit2-db", "2027-02-12", "13:30", 0)).then().statusCode(403);
  }

  @Test
  @TestSecurity(user = "ivan", roles = "admin")
  void an_admin_may_move_an_exam() throws Exception {
    move(solved(), time("sit2-db", "2027-02-12", "13:30", 0)).then().statusCode(200);
  }

  // ---------------------------------------------------------------- saving

  @Test
  void only_a_saved_move_writes_an_event() throws Exception {
    UUID id = solved();
    move(id, time("sit2-db", "2027-02-12", "13:30", 0)).then().statusCode(200);
    assertThat(store.eventTypes(id))
        .containsExactly("exam-planning-finished", "exam-planning-finished");
  }

  @Test
  void of_two_simultaneous_saves_with_one_version_only_one_is_stored() throws Exception {
    for (int i = 0; i < SimultaneousSaves.PAIRS; i++) {
      UUID id = solved();
      List<Integer> codes = new ArrayList<>();
      for (Response answer :
          SimultaneousSaves.answers(
              () -> move(id, time("sit2-db", "2027-02-12", "13:30", 0)),
              () -> move(id, room("sit2-math", halls.get(1), 0)))) {
        codes.add(answer.statusCode());
      }
      assertThat(codes).as("pair %d", i).containsExactlyInAnyOrder(200, 409);
      assertThat(status(id).getInt("version")).isEqualTo(1);
      assertThat(store.eventTypes(id)).hasSize(2);
    }
  }

  @Test
  void a_schedule_stored_before_the_version_existed_opens_with_version_0_and_can_be_moved()
      throws Exception {
    UUID newer = solved();
    UUID id = UUID.randomUUID();
    // The columns of the table before V21.
    QuarkusTransaction.requiringNew()
        .run(() ->
            entityManager
                .createNativeQuery(
                    "insert into exam_schedule (id, session_id, status, created_at, finished_at,"
                        + " time_limit_seconds, exam_count, unassigned, score, solution,"
                        + " publication) select ?1, session_id, status, created_at, finished_at,"
                        + " time_limit_seconds, exam_count, unassigned, score, solution,"
                        + " publication from exam_schedule where id = ?2")
                .setParameter(1, id)
                .setParameter(2, newer)
                .executeUpdate());

    assertThat(status(id).getInt("version")).isZero();
    move(id, time("sit2-db", "2027-02-12", "13:30", 0))
        .then()
        .statusCode(200)
        .body("version", equalTo(1));
  }
}
