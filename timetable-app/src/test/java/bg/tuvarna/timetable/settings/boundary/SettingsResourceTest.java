package bg.tuvarna.timetable.settings.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItems;

import bg.tuvarna.timetable.SimultaneousSaves;
import bg.tuvarna.timetable.planning.control.StoredRuns;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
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

  @Inject EntityManager em;
  @Inject StoredRuns storedRuns;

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

  @Test
  void two_first_saves_at_once_leave_one_of_the_two() throws Exception {
    Map<String, String> one = dates("2026-09-14", "2026-08-31", "2026-09-19");
    Map<String, String> other = dates("2026-09-21", "2027-01-11", "2027-01-30");
    try {
      for (int i = 0; i < SimultaneousSaves.PAIRS; i++) {
        forgetSavedSettings();
        SimultaneousSaves.bothAnswer200(() -> save(one), () -> save(other));

        assertThat(stored()).isIn(one, other);
      }
    } finally {
      forgetSavedSettings();
    }
  }

  @Test
  void refused_settings_keep_the_stored_ones_and_the_next_save_works() {
    Map<String, String> before = dates("2026-09-14", "2026-08-31", "2026-09-19");
    Map<String, String> next = dates("2026-09-21", "2027-01-11", "2027-01-30");
    try {
      save(before).then().statusCode(200);

      save(dates("2026-09-21", "2027-01-30", "2027-01-11")).then().statusCode(400);
      assertThat(stored()).isEqualTo(before);

      save(next).then().statusCode(200);
      assertThat(stored()).isEqualTo(next);
    } finally {
      forgetSavedSettings();
    }
  }

  @Test
  void a_part_time_period_over_366_days_is_refused_and_changes_no_setting() {
    Map<String, String> before = dates("2026-09-14", "2026-08-31", "2026-09-19");
    try {
      save(before).then().statusCode(200);

      // 367 days, and the year 2926 typed for 2026.
      for (String end : List.of("2027-09-01", "2926-09-19")) {
        save(dates("2026-09-21", "2026-08-31", end))
            .then()
            .statusCode(400)
            .body("detail", containsString("Задочно обучение"))
            .body("detail", containsString("най-много 366 дни"));
        assertThat(stored()).isEqualTo(before);
      }

      Map<String, String> longest = dates("2026-09-21", "2026-08-31", "2027-08-31");
      save(longest).then().statusCode(200);
      assertThat(stored()).isEqualTo(longest);
    } finally {
      forgetSavedSettings();
    }
  }

  private static Map<String, String> dates(String term, String partTimeStart, String partTimeEnd) {
    return Map.of(
        "termStartDate", term, "partTimeStartDate", partTimeStart, "partTimeEndDate", partTimeEnd);
  }

  private static Response save(Map<String, String> settings) {
    return given().contentType(ContentType.JSON).body(settings).put("/api/settings");
  }

  private static Map<String, String> stored() {
    Response settings = given().get("/api/settings");
    settings.then().statusCode(200);
    return dates(
        settings.path("termStartDate"),
        settings.path("partTimeStartDate"),
        settings.path("partTimeEndDate"));
  }

  /** A new database has no row in {@code app_setting}. */
  private void forgetSavedSettings() {
    QuarkusTransaction.requiringNew()
        .run(() -> em.createNativeQuery("delete from app_setting").executeUpdate());
  }

  @Test
  void changed_dates_announce_the_published_and_draft_timetables_once_per_save() {
    forgetSavedSettings();
    StoredRuns.Runs runs = storedRuns.create();
    try {
      // The defaults, saved for the first time, are the dates that are already in force.
      save(dates("2026-09-14", "2026-08-31", "2026-09-19")).then().statusCode(200);
      assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(1, 1, 1, 0, 0));

      // Term start and part-time period together: one event, not one per date.
      Map<String, String> next = dates("2026-09-21", "2027-01-11", "2027-01-30");
      save(next).then().statusCode(200);
      assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(2, 2, 1, 0, 0));

      save(next).then().statusCode(200);
      save(Map.of("termStartDate", "2026-09-21")).then().statusCode(200);
      assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(2, 2, 1, 0, 0));

      save(Map.of("termStartDate", "2026-09-28")).then().statusCode(200);
      assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(3, 3, 1, 0, 0));

      save(dates("2026-09-28", "2027-01-11", "2027-01-31")).then().statusCode(200);
      assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(4, 4, 1, 0, 0));
    } finally {
      forgetSavedSettings();
    }
  }

  @Test
  void refused_settings_announce_no_timetable() {
    StoredRuns.Runs runs = storedRuns.create();

    save(dates("2026-10-05", "2027-01-30", "2027-01-11")).then().statusCode(400);
    save(dates("2026-10-05", "2026-08-31", "2027-09-01")).then().statusCode(400);
    save(Map.of("termStartDate", "2026-10-05", "partTimeStartDate", "2026-08-31"))
        .then()
        .statusCode(400);
    save(Map.of()).then().statusCode(400);

    assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(1, 1, 1, 0, 0));
  }
}
