package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.control.ExamService;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import java.io.IOException;
import java.nio.file.Files;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;

/**
 * The whole exam path through the API on the synthetic session: import, generate, read, explain,
 * publish and cancel (F8, F13, F14, F15), with the role checks of Q004.
 */
@QuarkusTest
@Tag("component")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ExamSchedulesResourceTest {

  static final String SESSIONS = "/api/exam-sessions";
  static final String SCHEDULES = "/api/exam-schedules";

  @Inject ExamStore store;
  @Inject ExamScheduleService service;
  @Inject ExamService exams;

  /** A published and a draft schedule, made through the service as staff would. */
  private UUID[] publishedAndDraft() throws Exception {
    var input =
        Fixtures.mapper()
            .readValue(synthetic(), bg.tuvarna.timetable.exams.control.ExamSessionInput.class);
    UUID sessionId = service.importSession(input, null).id();
    UUID published = solvedByService(sessionId);
    service.publish(published, "maria");
    return new UUID[] {published, solvedByService(sessionId)};
  }

  private UUID solvedByService(UUID sessionId) throws InterruptedException {
    UUID id = service.start(sessionId, 1).orElseThrow().id();
    for (int i = 0; i < 60 && service.find(id).orElseThrow().status() == RunStatus.SOLVING; i++) {
      Thread.sleep(500);
    }
    assertThat(service.find(id).orElseThrow().status()).isEqualTo(RunStatus.SOLVED);
    return id;
  }

  static String synthetic() {
    try {
      return Files.readString(Fixtures.locateFile("data/synthetic/exam-session-regular.json"));
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }

  static UUID importSession() {
    return UUID.fromString(
        given()
            .contentType(ContentType.JSON)
            .body(synthetic())
            .queryParam("name", "Зимна сесия")
            .post(SESSIONS)
            .then()
            .statusCode(201)
            .body("name", equalTo("Зимна сесия"))
            .body("kind", equalTo("REGULAR"))
            .body("studyForm", equalTo("FULL_TIME"))
            .body("firstDay", equalTo("2027-01-25"))
            .body("exams", equalTo(11))
            .extract()
            .path("id"));
  }

  static UUID solvedSchedule(UUID sessionId) throws InterruptedException {
    UUID id =
        UUID.fromString(
            given()
                .contentType(ContentType.JSON)
                .body("{\"sessionId\":\"" + sessionId + "\",\"timeLimitSeconds\":2}")
                .post(SCHEDULES)
                .then()
                .statusCode(202)
                .body("status", equalTo("SOLVING"))
                .body("sessionId", equalTo(sessionId.toString()))
                .body("exams", equalTo(11))
                .extract()
                .path("id"));
    for (int i = 0; i < 60; i++) {
      String status =
          given().get(SCHEDULES + "/" + id).then().statusCode(200).extract().path("status");
      if (!"SOLVING".equals(status)) {
        assertThat(status).isEqualTo("SOLVED");
        return id;
      }
      Thread.sleep(500);
    }
    throw new AssertionError("Exam run " + id + " did not finish");
  }

  @Test
  @Order(1)
  @TestSecurity(user = "maria", roles = "staff")
  void staff_import_generate_read_explain_publish_and_cancel() throws InterruptedException {
    UUID sessionId = importSession();
    given().get(SESSIONS).then().statusCode(200).body("id", hasItem(sessionId.toString()));

    UUID id = solvedSchedule(sessionId);
    given()
        .get(SCHEDULES + "/" + id)
        .then()
        .statusCode(200)
        .body("publication", equalTo("DRAFT"))
        .body("score", notNullValue())
        .body("unassigned", equalTo(0))
        .body("finishedAt", notNullValue());
    assertThat(store.eventTypes(id)).containsExactly("exam-planning-finished");

    given()
        .get(SCHEDULES + "/" + id + "/exams")
        .then()
        .statusCode(200)
        .body("size()", equalTo(11))
        .body("date", everyItem(notNullValue()))
        .body("room", everyItem(notNullValue()))
        .body("id", hasItem("sit2-math"));
    given()
        .get(SCHEDULES + "/" + id + "/violations")
        .then()
        .statusCode(200)
        .body("rule", everyItem(containsString("E")));

    given()
        .post(SCHEDULES + "/" + id + "/publish")
        .then()
        .statusCode(200)
        .body("publication", equalTo("PUBLISHED"))
        .body("publishedBy", equalTo("maria"))
        .body("publishedAt", notNullValue());
    given().post(SCHEDULES + "/" + id + "/publish").then().statusCode(409);

    UUID newer = solvedSchedule(sessionId);
    given().post(SCHEDULES + "/" + newer + "/publish").then().statusCode(200);
    given()
        .get(SCHEDULES + "/" + id)
        .then()
        .body("publication", equalTo("CANCELLED"))
        .body("cancelledBy", equalTo("maria"));
    given().get(SCHEDULES).then().body("id", not(hasItem(id.toString())));
    given()
        .queryParam("includeCancelled", true)
        .get(SCHEDULES)
        .then()
        .body("id", hasItem(id.toString()));

    given()
        .post(SCHEDULES + "/" + newer + "/cancel")
        .then()
        .statusCode(200)
        .body("publication", equalTo("CANCELLED"));
    given()
        .post(SCHEDULES + "/" + newer + "/stop")
        .then()
        .statusCode(200)
        .body("status", equalTo("SOLVED"));
  }

  @Test
  @Order(2)
  @TestSecurity(user = "ivan", roles = "admin")
  void admin_may_do_what_staff_may() throws InterruptedException {
    UUID id = solvedSchedule(importSession());
    given().get(SCHEDULES + "/" + id + "/exams").then().statusCode(200);
    given().get(SCHEDULES + "/" + id + "/violations").then().statusCode(200);
    given().get(SESSIONS).then().statusCode(200);
    given().post(SCHEDULES + "/" + id + "/stop").then().statusCode(200);
    given()
        .post(SCHEDULES + "/" + id + "/publish")
        .then()
        .statusCode(200)
        .body("publishedBy", equalTo("ivan"));
    given().post(SCHEDULES + "/" + id + "/cancel").then().statusCode(200);
  }

  @Test
  @Order(3)
  void anonymous_sees_only_published_schedules_and_changes_nothing() {
    List<String> publications =
        given().get(SCHEDULES).then().statusCode(200).extract().path("publication");
    assertThat(publications).allMatch("PUBLISHED"::equals);

    UUID any = UUID.randomUUID();
    given().contentType(ContentType.JSON).body(synthetic()).post(SESSIONS).then().statusCode(401);
    given().get(SESSIONS).then().statusCode(401);
    given()
        .contentType(ContentType.JSON)
        .body("{\"sessionId\":\"" + any + "\"}")
        .post(SCHEDULES)
        .then()
        .statusCode(401);
    given().post(SCHEDULES + "/" + any + "/stop").then().statusCode(401);
    given().post(SCHEDULES + "/" + any + "/publish").then().statusCode(401);
    given().post(SCHEDULES + "/" + any + "/cancel").then().statusCode(401);
    // An unknown schedule answers like a draft, so the answer never tells that a draft exists.
    given().get(SCHEDULES + "/" + any).then().statusCode(401);
  }

  @Test
  @Order(4)
  void anonymous_reads_a_published_schedule_but_not_a_draft() throws Exception {
    UUID[] ids = publishedAndDraft();
    UUID published = ids[0];
    UUID draft = ids[1];

    given()
        .get(SCHEDULES + "/" + published)
        .then()
        .statusCode(200)
        .body("publication", equalTo("PUBLISHED"));
    given()
        .get(SCHEDULES + "/" + published + "/exams")
        .then()
        .statusCode(200)
        .body("size()", equalTo(11));
    given().get(SCHEDULES + "/" + published + "/violations").then().statusCode(200);
    given()
        .get(SCHEDULES)
        .then()
        .body("id", hasItem(published.toString()))
        .body("id", not(hasItem(draft.toString())));

    given().get(SCHEDULES + "/" + draft).then().statusCode(401);
    given().get(SCHEDULES + "/" + draft + "/exams").then().statusCode(401);
    given().get(SCHEDULES + "/" + draft + "/violations").then().statusCode(401);
  }

  @Test
  @Order(5)
  @TestSecurity(user = "student", roles = "student")
  void a_login_without_a_role_of_ours_is_forbidden() {
    UUID any = UUID.randomUUID();
    given().contentType(ContentType.JSON).body(synthetic()).post(SESSIONS).then().statusCode(403);
    given().get(SESSIONS).then().statusCode(403);
    given().post(SCHEDULES + "/" + any + "/publish").then().statusCode(403);
    given().get(SCHEDULES).then().statusCode(200);
  }

  @Test
  @Order(6)
  @TestSecurity(user = "maria", roles = "staff")
  void wrong_input_is_400_and_names_the_field() {
    String noFirstDay = synthetic().replace("\"firstDay\": \"2027-01-25\",", "");
    given()
        .contentType(ContentType.JSON)
        .body(noFirstDay)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body(containsString("firstDay"));

    String badDate = synthetic().replace("\"2027-01-25\"", "\"25.01.2027\"");
    given()
        .contentType(ContentType.JSON)
        .body(badDate)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body("detail", containsString("session.firstDay"));

    String badKind = synthetic().replace("\"kind\": \"REGULAR\"", "\"kind\": \"FINAL\"");
    given()
        .contentType(ContentType.JSON)
        .body(badKind)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body("detail", containsString("session.kind"));

    String badTime = synthetic().replace("\"08:00\"", "\"8 o'clock\"");
    given()
        .contentType(ContentType.JSON)
        .body(badTime)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body(containsString("startTimes"));

    String reversed =
        synthetic().replace("\"lastDay\": \"2027-02-12\"", "\"lastDay\": \"2027-01-01\"");
    given()
        .contentType(ContentType.JSON)
        .body(reversed)
        .post(SESSIONS)
        .then()
        .statusCode(400)
        .body("detail", containsString("lastDay"));

    given()
        .contentType(ContentType.JSON)
        .body("{\"timeLimitSeconds\":2}")
        .post(SCHEDULES)
        .then()
        .statusCode(400)
        .body(containsString("sessionId"));
    given()
        .contentType(ContentType.JSON)
        .body("{\"sessionId\":\"" + UUID.randomUUID() + "\"}")
        .post(SCHEDULES)
        .then()
        .statusCode(404);
  }

  private static final String FIXED_ROOM = "\"start\": \"08:00\", \"room\": \"517 Е\"";
  private static final String FIRST_ID = "\"id\": \"sit2-math\",";

  /** The synthetic session with one text replaced; fails when the text is not there. */
  private static String changed(String from, String to) {
    assertThat(synthetic()).contains(from);
    return synthetic().replace(from, to);
  }

  private static void refused(String document, String... named) {
    int before = given().get(SESSIONS).then().statusCode(200).extract().path("size()");
    String detail =
        given()
            .contentType(ContentType.JSON)
            .body(document)
            .post(SESSIONS)
            .then()
            .statusCode(400)
            .extract()
            .path("detail");
    assertThat(detail).contains(named);
    given().get(SESSIONS).then().statusCode(200).body("size()", equalTo(before));
  }

  @Test
  @Order(7)
  @TestSecurity(user = "maria", roles = "staff")
  void an_unknown_fixed_room_or_regular_exam_is_400_and_nothing_is_stored() {
    String unknownRoom = changed(FIXED_ROOM, FIXED_ROOM.replace("517 Е", "999 ЯЯ"));
    refused(unknownRoom, "sit2-networks", "fixed.room", "999 ЯЯ");
    refused(
        changed(FIRST_ID, FIRST_ID + "\"resitOf\": \"no-such-exam\","),
        "sit2-math",
        "resitOf",
        "no-such-exam");
    refused(
        changed(FIRST_ID, FIRST_ID + "\"resitOf\": \"sit2-math\","),
        "Изпит sit2-math",
        "resitOf „sit2-math“");
  }

  @Test
  @Order(8)
  @TestSecurity(user = "maria", roles = "staff")
  void a_stored_session_with_an_unknown_fixed_room_still_opens_and_is_planned()
      throws InterruptedException {
    String document = changed(FIXED_ROOM, FIXED_ROOM.replace("517 Е", "999 ЯЯ"));
    UUID sessionId = UUID.randomUUID();
    store.saveSession(
        new ExamStore.StoredSession(sessionId, "Стара", OffsetDateTime.now(), 11, document));

    given().get(SESSIONS).then().statusCode(200).body("id", hasItem(sessionId.toString()));
    UUID id = solvedSchedule(sessionId);
    given()
        .get(SCHEDULES + "/" + id + "/exams")
        .then()
        .statusCode(200)
        .body("size()", equalTo(11))
        .body("room", everyItem(notNullValue()));
  }

  @Test
  @Order(9)
  @TestSecurity(user = "maria", roles = "staff")
  void a_wish_of_an_unknown_teacher_is_imported_and_named_with_the_ignored_wishes()
      throws InterruptedException {
    String wishes = "\"teacherPreferences\": [";
    String document =
        changed(wishes, wishes + "{\"teacher\": \"Ивановв\", \"kind\": \"UNAVAILABLE\"},");
    String sessionId =
        given()
            .contentType(ContentType.JSON)
            .body(document)
            .post(SESSIONS)
            .then()
            .statusCode(201)
            .extract()
            .path("id");

    UUID id = solvedSchedule(UUID.fromString(sessionId));

    assertThat(exams.ignoredPreferences(service.schedule(id).orElseThrow()))
        .filteredOn(one -> one.teacher().equals("Ивановв"))
        .singleElement()
        .satisfies(
            one -> assertThat(one.reason()).isEqualTo("Преподавателят няма изпит в тази сесия"));
  }
}
