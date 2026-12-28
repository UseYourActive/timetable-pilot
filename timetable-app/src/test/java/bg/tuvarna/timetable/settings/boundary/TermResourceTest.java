package bg.tuvarna.timetable.settings.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.aMapWithSize;
import static org.hamcrest.Matchers.anEmptyMap;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import bg.tuvarna.timetable.commons.boundary.Roles;
import bg.tuvarna.timetable.commons.boundary.Tokens;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * The public term read (F4, F6, F11): the term start, the number of teaching weeks and the named
 * non-teaching days, for everybody without login; the part-time period stays staff-only.
 */
@QuarkusTest
@Tag("component")
class TermResourceTest {

  @Inject SettingsStore settings;
  @Inject CalendarStore calendar;
  @Inject EntityManager entityManager;

  private LocalDate termStart;
  private AcademicCalendar seeded;

  @BeforeEach
  void remember_the_settings() {
    termStart = settings.termStart();
    seeded = calendar.calendar();
  }

  @AfterEach
  void restore_the_settings() {
    settings.saveTermStart(termStart);
    calendar.replace(seeded.days());
  }

  private static String staff() {
    return Tokens.of("maria", Roles.STAFF);
  }

  @Test
  void anybody_reads_the_term_without_a_token() {
    given()
        .get("/api/term")
        .then()
        .statusCode(200)
        .body("termStartDate", notNullValue())
        .body("teachingWeeks", equalTo(15))
        .body("nonTeachingDays", notNullValue());
  }

  @Test
  void a_changed_term_start_is_read_without_a_token_and_the_default_without_a_saved_one() {
    given()
        .auth()
        .oauth2(staff())
        .contentType(ContentType.JSON)
        .body(Map.of("termStartDate", "2026-09-21"))
        .put("/api/settings")
        .then()
        .statusCode(200);
    given().get("/api/term").then().statusCode(200).body("termStartDate", equalTo("2026-09-21"));

    QuarkusTransaction.requiringNew()
        .run(() ->
            entityManager
                .createNativeQuery("delete from app_setting where setting_key = 'term-start-date'")
                .executeUpdate());
    given().get("/api/term").then().statusCode(200).body("termStartDate", equalTo("2026-09-14"));
  }

  @Test
  void the_named_non_teaching_days_come_sorted_by_first_day() {
    given()
        .auth()
        .oauth2(staff())
        .contentType(ContentType.JSON)
        .body(
            List.of(
                Map.of("name", "Коледа", "firstDay", "2026-12-24", "lastDay", "2027-01-01"),
                Map.of("name", "Съединение", "firstDay", "2026-09-22")))
        .put("/api/non-teaching-days")
        .then()
        .statusCode(200);
    given()
        .get("/api/term")
        .then()
        .statusCode(200)
        .body("nonTeachingDays.size()", equalTo(2))
        .body("nonTeachingDays[0].name", equalTo("Съединение"))
        .body("nonTeachingDays[0].firstDay", equalTo("2026-09-22"))
        // As in GET /api/non-teaching-days: a single day carries no last day (null).
        .body("nonTeachingDays[0].lastDay", nullValue())
        .body("nonTeachingDays[1].name", equalTo("Коледа"))
        .body("nonTeachingDays[1].firstDay", equalTo("2026-12-24"))
        .body("nonTeachingDays[1].lastDay", equalTo("2027-01-01"));
  }

  @Test
  void an_empty_calendar_gives_an_empty_list() {
    calendar.replace(List.of());
    given()
        .get("/api/term")
        .then()
        .statusCode(200)
        .body("$", hasKey("nonTeachingDays"))
        .body("nonTeachingDays", equalTo(List.of()));
  }

  @Test
  void the_part_time_period_is_not_public() {
    given()
        .get("/api/term")
        .then()
        .statusCode(200)
        .body("$", aMapWithSize(3))
        .body("$", not(hasKey("partTimeStartDate")))
        .body("$", not(hasKey("partTimeEndDate")))
        .body("$", not(hasKey("partTimeHolidays")))
        .body("$", not(anEmptyMap()));
  }

  @Test
  void a_refused_token_gets_401() {
    for (String token :
        List.of(Tokens.expired("maria", Roles.STAFF), Tokens.badlySigned("maria", Roles.ADMIN))) {
      given().auth().oauth2(token).get("/api/term").then().statusCode(401);
    }
  }

  @Test
  void the_staff_settings_and_calendar_stay_closed_to_anonymous_callers() {
    given().get("/api/settings").then().statusCode(401);
    given().get("/api/non-teaching-days").then().statusCode(401);
    String student = Tokens.of("student", "student");
    given().auth().oauth2(student).get("/api/settings").then().statusCode(403);
    given().auth().oauth2(student).get("/api/non-teaching-days").then().statusCode(403);
  }
}
