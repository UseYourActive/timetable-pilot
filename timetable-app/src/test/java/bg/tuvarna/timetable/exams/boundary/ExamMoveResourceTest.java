package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.SimultaneousSaves;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.exams.entity.ExamMove;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.planning.control.ChangedRooms;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.entity.CatalogRoom;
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
import io.agroal.api.AgroalDataSource;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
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

  /** One for each core of a CI runner. */
  private static final int THREADS = 4;

  @Inject ExamStore store;
  @Inject ExamScheduleService service;
  @Inject RoomCatalog catalog;
  @Inject AgroalDataSource dataSource;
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

  // ------------------------------------------------------------------ places (#869)

  private static Response placesOf(UUID id, String exam) {
    return given().queryParam("examId", exam).get(SCHEDULES + id + "/places");
  }

  private static JsonPath offered(UUID id, String exam) {
    return placesOf(id, exam).then().statusCode(200).extract().jsonPath();
  }

  /** The offered times as "2027-02-02 08:00", in the order of the answer. */
  private static List<String> times(JsonPath places) {
    List<Map<String, Object>> days = places.getList("times");
    return days.stream()
        .flatMap(day -> ((List<?>) day.get("starts")).stream().map(s -> day.get("date") + " " + s))
        .toList();
  }

  private static int preview(UUID id, Map<String, Object> body) {
    return move(id, with(body, "preview", true)).statusCode();
  }

  /**
   * Whether a preview of each move is accepted. The service answers here without HTTP, by {@link
   * #THREADS} threads at once: a preview stores nothing, and there are more than a thousand (#964).
   */
  private Map<ExamMove, Boolean> accepted(UUID id, Set<ExamMove> moves) throws Exception {
    Map<ExamMove, Future<Boolean>> answers = new LinkedHashMap<>();
    try (ExecutorService threads = Executors.newFixedThreadPool(THREADS)) {
      moves.forEach(move -> answers.put(move, threads.submit(() -> accepted(id, move))));
    }
    Map<ExamMove, Boolean> accepted = new LinkedHashMap<>();
    for (var answer : answers.entrySet()) {
      accepted.put(answer.getKey(), answer.getValue().get());
    }
    return accepted;
  }

  private boolean accepted(UUID id, ExamMove move) {
    try {
      assertThat(service.move(id, move, true)).as("%s", move).isPresent();
      return true;
    } catch (IllegalArgumentException refused) {
      return false;
    }
  }

  @Test
  void the_places_are_exactly_what_a_move_accepts_and_asking_changes_nothing() throws Exception {
    ObjectNode document = document();
    ((ArrayNode) document.required("session").required("startTimes")).add("18:00");
    UUID id = solved(document);
    var before = exams(id);
    String statusBefore = given().get(SCHEDULES + id).asString();
    int events = store.eventTypes(id).size();

    Map<ExamMove, Boolean> expected = new LinkedHashMap<>();
    for (String exam : places.keySet()) {
      JsonPath answer = offered(id, exam);
      List<String> times = times(answer);
      List<String> rooms = answer.getList("rooms.id");
      assertThat(times).isSorted().noneMatch(time -> time.startsWith("2027-02-01"));
      assertThat(rooms).isSorted();
      boolean agreed = exam.equals("sit2-networks");
      assertThat(times.isEmpty()).as(exam).isEqualTo(agreed);
      assertThat(rooms.isEmpty()).as(exam).isEqualTo(agreed);

      String present = places.get(exam).get("date") + " " + places.get(exam).get("start");
      for (LocalDate day = LocalDate.of(2027, 1, 25);
          !day.isAfter(LocalDate.of(2027, 2, 12));
          day = day.plusDays(1)) {
        for (String start : List.of("08:00", "13:30", "18:00")) {
          String time = day + " " + start;
          expected.put(
              new ExamMove(exam, day, LocalTime.parse(start), null, 0),
              times.contains(time) && !time.equals(present));
        }
      }
      for (String room : rooms) {
        expected.put(
            new ExamMove(exam, null, null, room, 0), !room.equals(places.get(exam).get("roomId")));
      }
      // The endpoint answers like the service: one time it accepts, and the present one refused.
      if (!agreed) {
        String[] free =
            times.stream().filter(t -> !t.equals(present)).findFirst().orElseThrow().split(" ");
        assertThat(preview(id, time(exam, free[0], free[1], 0))).as(exam).isEqualTo(200);
      }
      String[] now = present.split(" ");
      assertThat(preview(id, time(exam, now[0], now[1], 0))).as(exam).isEqualTo(400);
    }

    Map<ExamMove, Boolean> accepted = accepted(id, expected.keySet());
    assertThat(accepted).hasSizeGreaterThan(places.size() * 57);
    expected.forEach(
        (move, offered) -> assertThat(accepted.get(move)).as("%s", move).isEqualTo(offered));

    assertThat(exams(id)).isEqualTo(before);
    assertThat(given().get(SCHEDULES + id).asString()).isEqualTo(statusBefore);
    assertThat(store.eventTypes(id)).hasSize(events);
  }

  @Test
  void the_places_name_the_exams_of_the_sitting_and_suit_the_longest() throws Exception {
    ObjectNode document = document();
    ((ArrayNode) document.required("session").required("startTimes")).add("17:00");
    exam(document, "sit2-oop-1").put("durationHours", 3);
    UUID id = solved(document);

    JsonPath answer = offered(id, "sit2-oop-1");
    assertThat(answer.getList("movedTogether.id", String.class)).containsExactly("sit2-oop-2");
    assertThat(answer.getMap("movedTogether[0]")).isEqualTo(exams(id).get("sit2-oop-2"));
    assertThat(times(answer)).contains("2027-02-02 13:30").doesNotContain("2027-02-02 17:00");
    // The same length alone fits at 17:00 (until 19:45).
    assertThat(times(offered(id, "sit2-db"))).contains("2027-02-02 17:00");
    assertThat(offered(id, "sit2-db").getList("movedTogether")).isEmpty();
  }

  @Test
  void agreed_places_are_empty_with_the_reason() throws Exception {
    UUID withRoom = solved();
    JsonPath fixed = offered(withRoom, "sit2-networks");
    assertThat(fixed.getList("times")).isEmpty();
    assertThat(fixed.getList("rooms")).isEmpty();
    assertThat(fixed.getString("timeRefusal")).contains("sit2-networks", "E10");
    assertThat(fixed.getString("roomRefusal")).contains("sit2-networks", "E10");

    ObjectNode document = document();
    ((ObjectNode) exam(document, "sit2-networks").required("fixed")).remove("room");
    exam(document, "sit2-oop-2").putObject("fixed").put("date", "2027-02-08").put("start", "08:00");
    UUID withoutRoom = solved(document);
    for (var agreed :
        Map.of("sit2-networks", "sit2-networks", "sit2-oop-1", "sit2-oop-2").entrySet()) {
      JsonPath answer = offered(withoutRoom, agreed.getKey());
      assertThat(answer.getList("times")).isEmpty();
      assertThat(answer.getString("timeRefusal")).contains(agreed.getValue(), "E10");
      assertThat(answer.getList("rooms")).isNotEmpty();
      assertThat(answer.getMap("")).as("absent, not null").doesNotContainKey("roomRefusal");
    }
    assertThat(offered(withoutRoom, "sit2-db").getMap(""))
        .as("nothing is agreed")
        .containsOnlyKeys("times", "rooms", "movedTogether");
  }

  @Test
  void a_day_that_became_non_teaching_is_offered_only_to_an_exam_on_it() throws Exception {
    UUID id = solved();
    AcademicCalendar before = calendar.calendar();
    try {
      calendar.replace(
          List.of(
              NonTeachingDay.of("Ректорски ден", LocalDate.of(2027, 2, 10), null),
              NonTeachingDay.of("Ремонт", LocalDate.of(2027, 2, 11), null)));

      assertThat(times(offered(id, "sit2-db")))
          .contains("2027-02-11 08:00", "2027-02-11 13:30")
          .noneMatch(time -> time.startsWith("2027-02-10"));
      assertThat(times(offered(id, "sit2-math")))
          .noneMatch(time -> time.startsWith("2027-02-10") || time.startsWith("2027-02-11"));
    } finally {
      calendar.replace(before.days());
    }
  }

  @Test
  void an_unplaced_exam_gets_places_that_a_move_accepts() throws Exception {
    places.remove("sit2-db");
    UUID id = solved();

    JsonPath answer = offered(id, "sit2-db");
    List<String> times = times(answer);
    List<String> rooms = answer.getList("rooms.id");
    assertThat(times).hasSize(28);
    assertThat(rooms).containsAll(halls);
    for (String time : times) {
      String[] at = time.split(" ");
      assertThat(preview(id, with(time("sit2-db", at[0], at[1], 0), "roomId", rooms.getFirst())))
          .as(time)
          .isEqualTo(200);
    }
    for (String room : rooms) {
      Map<String, Object> body = time("sit2-db", "2027-02-11", "08:00", 0);
      assertThat(preview(id, with(body, "roomId", room))).as(room).isEqualTo(200);
    }
  }

  @Test
  void places_without_a_known_exam_are_400_and_of_an_unknown_schedule_404() throws Exception {
    UUID id = solved();
    placesOf(id, "no/such")
        .then()
        .statusCode(400)
        .body("detail", containsString("Няма изпит no/such"));
    placesOf(id, " ").then().statusCode(400).body("detail", containsString("Липсва examId"));
    given()
        .get(SCHEDULES + id + "/places")
        .then()
        .statusCode(400)
        .body("detail", containsString("Липсва examId"));
    placesOf(UUID.randomUUID(), "sit2-db").then().statusCode(404);
  }

  @Test
  void only_a_solved_draft_has_places() throws Exception {
    UUID solving = started(document());
    noPlaces(solving, "не е завършен");
    UUID failed = started(document());
    store.finish(failed, RunStatus.FAILED, OffsetDateTime.now(), null, null, "грешка", 11);
    noPlaces(failed, "не е завършен");

    UUID id = solved();
    move(id, time("sit2-db", "2027-02-12", "13:30", 0)).then().statusCode(200);
    placesOf(id, "sit2-db").then().statusCode(200);
    store.transition(id, Publication.Action.PUBLISH, "maria", OffsetDateTime.now());
    noPlaces(id, "публикуван");
    store.transition(id, Publication.Action.CANCEL, "maria", OffsetDateTime.now());
    noPlaces(id, "отменен");
  }

  private static void noPlaces(UUID id, String why) {
    placesOf(id, "sit2-db").then().statusCode(409).body("detail", containsString(why));
  }

  /** A published schedule, which everybody may read. */
  private UUID published() throws Exception {
    UUID id = solved();
    store.transition(id, Publication.Action.PUBLISH, "maria", OffsetDateTime.now());
    given().get(SCHEDULES + id + "/exams").then().statusCode(200);
    return id;
  }

  @Test
  @TestSecurity
  void a_visitor_gets_401_for_places_also_of_a_published_schedule() throws Exception {
    placesOf(solved(), "sit2-db").then().statusCode(401);
    placesOf(published(), "sit2-db").then().statusCode(401);
  }

  @Test
  @TestSecurity(user = "petar", roles = "student")
  void a_login_without_a_staff_role_gets_403_for_places_also_of_a_published_schedule()
      throws Exception {
    placesOf(solved(), "sit2-db").then().statusCode(403);
    placesOf(published(), "sit2-db").then().statusCode(403);
  }

  @Test
  @TestSecurity(user = "ivan", roles = "admin")
  void an_admin_may_ask_for_places() throws Exception {
    placesOf(solved(), "sit2-db").then().statusCode(200);
  }

  // ------------------------------------------------------------------ corrected rooms (#891)

  private Room room(String id) {
    return catalog.rooms().stream().filter(room -> room.id().equals(id)).findFirst().orElseThrow();
  }

  private static void correct(Room room, RoomType type, int seats, boolean closed) {
    Map<String, Object> body = new HashMap<>();
    body.put("type", type.name());
    body.put("capacity", seats);
    body.put("hasProjector", room.hasProjector());
    body.put("hasPc", room.hasPc());
    body.put("closed", closed);
    given()
        .contentType(ContentType.JSON)
        .body(body)
        .put("/api/rooms/{roomId}", room.id())
        .then()
        .statusCode(200);
  }

  @Test
  void stored_exams_stay_in_a_room_that_is_closed_made_smaller_or_retyped() throws Exception {
    List<CatalogRoom> seeded = catalog.catalogRooms();
    UUID id = solved();
    var before = exams(id);
    Room hall = room(halls.get(0));
    Room agreed = room("517 Е");
    try {
      for (Room room : List.of(hall, agreed)) {
        correct(room, room.type(), room.capacity(), true);
        assertThat(exams(id)).as("closed").isEqualTo(before);
        correct(room, room.type(), 1, false);
        assertThat(exams(id)).as("fewer seats").isEqualTo(before);
        correct(room, RoomType.SEMINAR_ROOM, room.capacity(), false);
        assertThat(exams(id)).as("another type").isEqualTo(before);
        correct(room, RoomType.SPORTS_HALL, room.capacity(), true);
        assertThat(exams(id)).as("a closed sports hall").isEqualTo(before);
        given().get(SCHEDULES + id + "/violations").then().statusCode(200);
      }
      // By hand: another time in the same room is fine, another exam into the closed room is not.
      refused(id, room("sit2-english-1", halls.get(0), 0), "Няма зала за изпити");
      correct(hall, hall.type(), hall.capacity(), true);
      refused(id, room("sit2-english-1", halls.get(0), 0), "е затворена");
      move(id, with(time("sit2-math", "2027-01-28", "08:00", 0), "preview", true))
          .then()
          .statusCode(200);
    } finally {
      ChangedRooms.restore(catalog, dataSource, seeded);
    }
  }

  @Test
  void a_session_with_a_closed_agreed_room_is_refused_but_an_older_one_still_starts()
      throws Exception {
    List<CatalogRoom> seeded = catalog.catalogRooms();
    String session = ExamSchedulesResourceTest.importSession().toString();
    Room agreed = room("517 Е");
    String run;
    try {
      correct(agreed, agreed.type(), agreed.capacity(), true);
      String detail =
          given()
              .contentType(ContentType.JSON)
              .body(ExamSchedulesResourceTest.synthetic())
              .post("/api/exam-sessions")
              .then()
              .statusCode(400)
              .extract()
              .path("detail");
      assertThat(detail).contains("sit2-networks", "517 Е", "затворена");

      run =
          given()
              .contentType(ContentType.JSON)
              .body(Map.of("sessionId", session, "timeLimitSeconds", 2))
              .post("/api/exam-schedules")
              .then()
              .statusCode(202)
              .extract()
              .path("id");
      UUID id = UUID.fromString(run);
      for (int i = 0; i < 100 && status(id).getString("status").equals("SOLVING"); i++) {
        Thread.sleep(200);
      }
      assertThat(status(id).getString("status")).isEqualTo("SOLVED");
      assertThat(exams(id).values()).noneMatch(exam -> "517 Е".equals(exam.get("room")));
      assertPlannedElsewhere(id);
    } finally {
      ChangedRooms.restore(catalog, dataSource, seeded);
    }
    assertPlannedElsewhere(UUID.fromString(run));
  }

  /** The exam has its agreed time and the open room of the run, also after the room is reopened. */
  private static void assertPlannedElsewhere(UUID id) {
    Map<String, Object> exam = exams(id).get("sit2-networks");
    assertThat(exam).containsEntry("date", "2027-01-27").containsEntry("start", "08:00");
    assertThat(exam.get("room")).isNotNull().isNotEqualTo("517 Е");
  }
}
