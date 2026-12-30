package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.startsWith;

import bg.tuvarna.timetable.datasets.control.DatasetStore;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.export.control.CalendarFileStore;
import bg.tuvarna.timetable.export.entity.CalendarFile;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.control.TimetableStore;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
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
 * The calendar files and their stable subscription address (F12, ticket #40). Tests without
 * {@code @TestSecurity} call as an anonymous visitor (Q004).
 */
@QuarkusTest
@Tag("component")
class CalendarsResourceTest {

  @Inject TimetableStore store;
  @Inject DatasetStore datasets;
  @Inject CalendarFileStore calendars;
  @Inject TimetableService service;

  private UUID datasetId;
  private String teacherKey;

  @BeforeEach
  void dataset() {
    DatasetInfo info =
        new DatasetInfo(
            UUID.randomUUID(),
            "calendars",
            OffsetDateTime.now(ZoneOffset.UTC),
            new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0),
            List.of());
    datasets.save(info, "{\"teachers\":[]}");
    datasetId = info.id();
    teacherKey = "teacher-" + UUID.randomUUID();
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_subscription_link_stays_the_same_after_re_publishing() {
    UUID first = solvedWithCalendar("SUMMARY:first run");
    given().post("/api/timetables/" + first + "/publish").then().statusCode(200);
    String link =
        given()
            .get("/api/timetables/" + first + "/calendars")
            .then()
            .statusCode(200)
            .extract()
            .path("find { it.key == '" + teacherKey + "' }.url");

    given()
        .get(link)
        .then()
        .statusCode(200)
        .contentType(startsWith("text/calendar"))
        .body(containsString("first run"));

    UUID second = solvedWithCalendar("SUMMARY:second run");
    given().post("/api/timetables/" + second + "/publish").then().statusCode(200);

    given()
        .get("/api/timetables/" + second + "/calendars")
        .then()
        .body("find { it.key == '" + teacherKey + "' }.url", equalTo(link));
    given().get(link).then().statusCode(200).body(containsString("second run"));
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void the_list_names_groups_first_with_their_kind_and_link() {
    UUID id = solvedWithCalendar("SUMMARY:x");
    calendars.save(
        new CalendarFile(
            id, "group-0123456789abcdef", "АИУКС, 1 курс, група 1", "BEGIN:VCALENDAR", now()));

    given()
        .get("/api/timetables/" + id + "/calendars")
        .then()
        .statusCode(200)
        .body("", hasSize(2))
        .body("[0].kind", equalTo("GROUP"))
        .body("[0].url", equalTo("/api/calendars/group-0123456789abcdef"))
        .body("[1].kind", equalTo("TEACHER"))
        .body("[1].name", equalTo("Н. Иванов"));
  }

  @Test
  void a_draft_calendar_is_not_served() {
    solvedWithCalendar("SUMMARY:draft");
    given().get("/api/calendars/" + teacherKey).then().statusCode(404);
  }

  @Test
  void without_login_a_published_timetable_lists_its_calendars_and_serves_them() {
    UUID id = solvedWithCalendar("SUMMARY:public");
    service.publish(id, "maria");

    String link =
        given()
            .get("/api/timetables/" + id + "/calendars")
            .then()
            .statusCode(200)
            .extract()
            .path("find { it.key == '" + teacherKey + "' }.url");
    given().get(link).then().statusCode(200).body(containsString("public"));
  }

  @Test
  void without_login_a_draft_does_not_reveal_its_calendars() {
    UUID draft = solvedWithCalendar("SUMMARY:draft");
    given().get("/api/timetables/" + draft + "/calendars").then().statusCode(401);
  }

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void an_unknown_timetable_has_no_calendars() {
    given().get("/api/timetables/" + UUID.randomUUID() + "/calendars").then().statusCode(404);
  }

  @Test
  void a_key_of_another_shape_is_rejected() {
    given().get("/api/calendars/other-key").then().statusCode(400);
  }

  @ParameterizedTest
  @ValueSource(strings = {"*/*", "text/calendar", "text/html,*/*;q=0.8", "application/json"})
  void a_refused_key_is_answered_as_json_whatever_the_client_accepts(String accept) {
    given()
        .accept(accept)
        .get("/api/calendars/foo")
        .then()
        .statusCode(400)
        .contentType(ContentType.JSON)
        .body("status", equalTo(400))
        .body("detail", equalTo("Грешно поле calendarKey: непозволена стойност."));
  }

  private UUID solvedWithCalendar(String content) {
    UUID id = UUID.randomUUID();
    TimetableRun run =
        new TimetableRun(id, datasetId, RunStatus.SOLVING, now(), null, 60, 0, 0, null, null);
    store.create(run);
    store.finish(id, RunStatus.SOLVED, run.createdAt().plusSeconds(1), "0hard/0soft", "[]", null);
    calendars.save(
        new CalendarFile(
            id, teacherKey, "Н. Иванов", "BEGIN:VCALENDAR\n" + content + "\nEND:VCALENDAR", now()));
    return id;
  }

  private static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS);
  }
}
