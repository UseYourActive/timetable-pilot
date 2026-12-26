package bg.tuvarna.timetable.settings.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItems;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Settings: the first teaching day can be changed in the UI. */
@QuarkusTest
@Tag("component")
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class SettingsResourceTest {

  @Test
  void first_teaching_day_defaults_to_the_configuration_and_can_be_changed() {
    given()
        .get("/api/settings")
        .then()
        .statusCode(200)
        .body("termStartDefault", equalTo("2026-09-14"));
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("termStartDate", "2026-09-21"))
        .put("/api/settings")
        .then()
        .statusCode(200)
        .body("termStartDate", equalTo("2026-09-21"));
    given().get("/api/settings").then().body("termStartDate", equalTo("2026-09-21"));
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("termStartDate", "2026-09-14"))
        .put("/api/settings")
        .then()
        .statusCode(200);
  }

  @Test
  void the_part_time_period_can_be_chosen() {
    given()
        .get("/api/settings")
        .then()
        .statusCode(200)
        .body("partTimeStartDate", equalTo("2026-08-31"))
        .body("partTimeEndDate", equalTo("2026-09-19"))
        .body("partTimeHolidays", equalTo(List.of("2026-09-06", "2026-09-07")));
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "termStartDate", "2026-09-14",
                "partTimeStartDate", "2027-01-11",
                "partTimeEndDate", "2027-01-30",
                "partTimeHolidays", List.of("2027-01-21", "2027-01-20")))
        .put("/api/settings")
        .then()
        .statusCode(200)
        .body("partTimeStartDate", equalTo("2027-01-11"))
        .body("partTimeEndDate", equalTo("2027-01-30"))
        // The free days come from the academic calendar only; the sent ones are ignored.
        .body("partTimeHolidays", equalTo(List.of()))
        .body("nonTeachingDates", hasItems("2026-09-07", "2027-01-01"));
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "termStartDate", "2026-09-14",
                "partTimeStartDate", "2026-08-31",
                "partTimeEndDate", "2026-09-19"))
        .put("/api/settings")
        .then()
        .statusCode(200);
  }

  @Test
  void a_period_that_ends_before_it_starts_or_has_one_end_is_rejected() {
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "termStartDate", "2026-09-14",
                "partTimeStartDate", "2026-09-19",
                "partTimeEndDate", "2026-08-31"))
        .put("/api/settings")
        .then()
        .statusCode(400);
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("termStartDate", "2026-09-14", "partTimeStartDate", "2026-09-19"))
        .put("/api/settings")
        .then()
        .statusCode(400);
  }

  @Test
  void a_missing_date_is_rejected() {
    given().contentType(ContentType.JSON).body("{}").put("/api/settings").then().statusCode(400);
  }
}
