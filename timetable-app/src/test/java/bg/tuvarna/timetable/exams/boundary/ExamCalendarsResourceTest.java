package bg.tuvarna.timetable.exams.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.startsWith;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.control.ExamStore;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.export.control.ExamCalendarFileStore;
import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import com.fasterxml.jackson.core.JsonProcessingException;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * The exam calendar files and their stable subscription address (F12, ticket #259). Runs are stored
 * as solved drafts through the store, without solving, and their files through {@link
 * ExamCalendarFileStore#save}. Tests without {@code @TestSecurity} call as an anonymous visitor
 * (Q004).
 */
@QuarkusTest
@Tag("component")
class ExamCalendarsResourceTest {

  static final String CALENDARS = "/api/exam-calendars/";

  @Inject ExamStore store;
  @Inject ExamScheduleService service;
  @Inject ExamCalendarFileStore calendars;

  private UUID sessionId;
  private String groupKey;
  private String teacherKey;

  @BeforeEach
  void session() {
    sessionId = newSession();
    groupKey = "exam-group-" + hex16();
    teacherKey = "exam-teacher-" + hex16();
  }

  @Test
  void without_login_the_newest_published_file_is_served_as_text_calendar() {
    UUID id = solved(sessionId);
    file(id, teacherKey, "Н. Иванов", "SUMMARY:published");
    service.publish(id, "maria");

    given()
        .get(CALENDARS + teacherKey)
        .then()
        .statusCode(200)
        .contentType(startsWith("text/calendar"))
        .body(equalTo(content("SUMMARY:published")));
  }

  @Test
  void the_same_address_follows_publishing_and_cancelling() {
    UUID other = solved(newSession());
    file(other, teacherKey, "Н. Иванов", "SUMMARY:other session");
    service.publish(other, "maria");
    UUID first = solved(sessionId);
    file(first, teacherKey, "Н. Иванов", "SUMMARY:first");
    service.publish(first, "maria");
    given().get(CALENDARS + teacherKey).then().statusCode(200).body(containsString("first"));

    UUID second = solved(sessionId);
    file(second, teacherKey, "Н. Иванов", "SUMMARY:second");
    service.publish(second, "maria");
    given().get(CALENDARS + teacherKey).then().statusCode(200).body(containsString("second"));

    service.cancel(second, "maria");
    given()
        .get(CALENDARS + teacherKey)
        .then()
        .statusCode(200)
        .body(containsString("other session"));

    service.cancel(other, "maria");
    given()
        .get(CALENDARS + teacherKey)
        .then()
        .statusCode(404)
        .body("detail", equalTo("Няма публикуван календар " + teacherKey));
  }

  @ParameterizedTest
  @ValueSource(strings = {"*/*", "text/calendar", "text/html,*/*;q=0.8", "application/json"})
  void a_refused_key_is_answered_as_json_whatever_the_client_accepts(String accept) {
    given()
        .accept(accept)
        .get("/api/exam-calendars/foo")
        .then()
        .statusCode(400)
        .contentType(ContentType.JSON)
        .body("status", equalTo(400))
        .body("detail", equalTo("Грешно поле calendarKey: непозволена стойност."));
  }

  @Test
  void a_key_that_only_a_draft_has_is_404() {
    file(solved(sessionId), groupKey, "АИУКС, 1 курс, група 1", "SUMMARY:draft");
    given()
        .get(CALENDARS + groupKey)
        .then()
        .statusCode(404)
        .body("detail", equalTo("Няма публикуван календар " + groupKey));
  }

  @Test
  void a_key_of_another_shape_is_400() {
    given().get(CALENDARS + "group-abc").then().statusCode(400);
    given().get(CALENDARS + "exam-group-XYZ").then().statusCode(400);
    given().get(CALENDARS + "exam-group-ABCDEF0123456789").then().statusCode(400);
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void staff_list_a_draft_groups_first_then_examiners_each_by_name() {
    UUID id = solved(sessionId);
    String groupB = "exam-group-" + hex16();
    String teacherA = "exam-teacher-" + hex16();
    file(id, teacherKey, "Н. Иванов", "x");
    file(id, groupB, "СИТ, 2 курс, група 2", "x");
    file(id, teacherA, "А. Петров", "x");
    file(id, groupKey, "АИУКС, 1 курс, група 1", "x");

    given()
        .get("/api/exam-schedules/" + id + "/calendars")
        .then()
        .statusCode(200)
        .body("", hasSize(4))
        .body("kind", equalTo(List.of("GROUP", "GROUP", "TEACHER", "TEACHER")))
        .body(
            "name",
            equalTo(
                List.of(
                    "АИУКС, 1 курс, група 1", "СИТ, 2 курс, група 2", "А. Петров", "Н. Иванов")))
        .body("key", equalTo(List.of(groupKey, groupB, teacherA, teacherKey)))
        .body("[0].url", equalTo(CALENDARS + groupKey))
        .body("[3].url", equalTo(CALENDARS + teacherKey));
  }

  @Test
  void without_login_a_draft_does_not_reveal_its_calendars() {
    UUID draft = solved(sessionId);
    file(draft, groupKey, "АИУКС, 1 курс, група 1", "x");
    given().get("/api/exam-schedules/" + draft + "/calendars").then().statusCode(401);
  }

  @Test
  void without_login_a_published_schedule_lists_its_calendars_and_the_link_serves_the_file() {
    UUID id = solved(sessionId);
    file(id, groupKey, "АИУКС, 1 курс, група 1", "SUMMARY:public");
    service.publish(id, "maria");

    String link =
        given()
            .get("/api/exam-schedules/" + id + "/calendars")
            .then()
            .statusCode(200)
            .extract()
            .path("[0].url");
    given().get(link).then().statusCode(200).body(containsString("public"));
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void an_unknown_schedule_is_404() {
    given().get("/api/exam-schedules/" + UUID.randomUUID() + "/calendars").then().statusCode(404);
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_schedule_without_stored_files_lists_none() {
    UUID id = solved(sessionId);
    given()
        .get("/api/exam-schedules/" + id + "/calendars")
        .then()
        .statusCode(200)
        .body("", hasSize(0));
  }

  // ------------------------------------------------------------------ data

  /** The synthetic session, imported as staff would, so other tests can still list sessions. */
  private UUID newSession() {
    try {
      var input =
          Fixtures.mapper()
              .readValue(
                  ExamSchedulesResourceTest.synthetic(),
                  bg.tuvarna.timetable.exams.control.ExamSessionInput.class);
      return service.importSession(input, null).id();
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  /** A solved draft of the session, as the solver would leave it. */
  private UUID solved(UUID session) {
    UUID id = UUID.randomUUID();
    ExamRun run = ExamRun.started(id, session, now(), 1, 0);
    store.create(run);
    store.finish(
        id, RunStatus.SOLVED, run.createdAt().plusSeconds(1), "0hard/0soft", "[]", null, 0);
    return id;
  }

  private void file(UUID examScheduleId, String key, String name, String body) {
    calendars.save(new ExamCalendarFile(examScheduleId, key, name, content(body), now()));
  }

  private static String content(String body) {
    return "BEGIN:VCALENDAR\n" + body + "\nEND:VCALENDAR";
  }

  private static String hex16() {
    return UUID.randomUUID().toString().replace("-", "").substring(0, 16);
  }

  private static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
  }
}
