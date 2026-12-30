package bg.tuvarna.timetable.settings.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.hamcrest.Matchers.startsWith;

import bg.tuvarna.timetable.SimultaneousSaves;
import bg.tuvarna.timetable.planning.control.StoredRuns;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** The academic calendar (F6): staff enter holidays as single days and ranges. */
@QuarkusTest
@Tag("component")
@TestSecurity(user = "maria", roles = "staff")
class AcademicCalendarResourceTest {

  private static final String PATH = "/api/non-teaching-days";

  @Inject CalendarStore store;
  @Inject StoredRuns storedRuns;

  private AcademicCalendar seeded;

  @BeforeEach
  void remember_the_list() {
    seeded = store.calendar();
  }

  @AfterEach
  void restore_the_list() {
    store.replace(seeded.days());
  }

  @Test
  void the_public_holidays_are_there_from_the_start() {
    given()
        .get(PATH)
        .then()
        .statusCode(200)
        .body("firstDay", hasItem("2026-09-22"))
        .body("firstDay", hasItem("2027-05-02"))
        .body("find { it.firstDay == '2026-12-25' }.name", equalTo("Коледа"));
  }

  @Test
  void staff_enter_single_days_and_ranges() {
    given()
        .contentType(ContentType.JSON)
        .body(
            List.of(
                Map.of("name", "Студентски празник", "firstDay", "2026-12-08"),
                Map.of(
                    "name", "Коледна ваканция", "firstDay", "2026-12-21", "lastDay", "2027-01-03")))
        .put(PATH)
        .then()
        .statusCode(200)
        .body("$", hasSize(2))
        .body("[0].name", equalTo("Студентски празник"))
        .body("[0].lastDay", nullValue())
        .body("[1].lastDay", equalTo("2027-01-03"));
    given().get(PATH).then().body("$", hasSize(2)).body("[1].firstDay", equalTo("2026-12-21"));
    given()
        .get("/api/settings")
        .then()
        .body("nonTeachingDates", hasItem("2026-12-08"))
        .body("nonTeachingDates", hasItem("2026-12-31"))
        .body("nonTeachingDates", not(hasItem("2026-09-22")));
  }

  @Test
  void overlapping_and_reversed_ranges_are_refused_and_keep_the_list() {
    given()
        .contentType(ContentType.JSON)
        .body(
            List.of(
                Map.of("name", "Ваканция", "firstDay", "2026-12-21", "lastDay", "2027-01-03"),
                Map.of("name", "Коледа", "firstDay", "2026-12-25")))
        .put(PATH)
        .then()
        .statusCode(400);
    given()
        .contentType(ContentType.JSON)
        .body(
            List.of(Map.of("name", "Ваканция", "firstDay", "2027-01-03", "lastDay", "2026-12-21")))
        .put(PATH)
        .then()
        .statusCode(400);
    given()
        .contentType(ContentType.JSON)
        .body(List.of(Map.of("name", " ", "firstDay", "2027-01-03")))
        .put(PATH)
        .then()
        .statusCode(400);
    given().get(PATH).then().body("$", hasSize(seeded.days().size()));
  }

  @Test
  void the_public_holidays_of_a_year_are_offered_without_storing_them() {
    given()
        .queryParam("year", 2028)
        .get(PATH + "/public-holidays")
        .then()
        .statusCode(200)
        .body("find { it.name == 'Великден' }.firstDay", equalTo("2028-04-16"));
    given().get(PATH).then().body("firstDay", not(hasItem("2028-04-16")));
  }

  @Test
  void a_missing_year_is_refused_with_the_field_and_a_reason() {
    given()
        .get(PATH + "/public-holidays")
        .then()
        .statusCode(400)
        .contentType(ContentType.JSON)
        .body("title", equalTo("Bad Request"))
        .body("status", equalTo(400))
        .body("detail", equalTo("Грешно поле year: липсва задължително поле."));
  }

  @ParameterizedTest
  @CsvSource({"1800, поне 1900", "3000, най-много 2999"})
  void a_year_out_of_range_is_refused_with_the_limit(int year, String limit) {
    given()
        .header("Accept-Language", "en")
        .queryParam("year", year)
        .get(PATH + "/public-holidays")
        .then()
        .statusCode(400)
        .body("detail", equalTo("Грешно поле year: стойността трябва да е " + limit + "."));
  }

  @Test
  void a_save_without_a_body_is_refused_and_keeps_the_list() {
    List<String> before = storedDays();
    given()
        .contentType(ContentType.JSON)
        .put(PATH)
        .then()
        .statusCode(400)
        .body("detail", startsWith("Грешно поле "))
        .body("detail", containsString("липсва"));
    assertThat(storedDays()).isEqualTo(before);
  }

  @Test
  void an_error_that_is_no_broken_limit_has_no_violations() {
    save(List.of(Map.of("name", "Ваканция", "firstDay", "2027-01-03", "lastDay", "2026-12-21")))
        .then()
        .statusCode(400)
        .body("$", hasKey("detail"))
        .body("$", not(hasKey("violations")));
  }

  @Test
  @TestSecurity(user = "student", roles = "student")
  void a_login_without_the_staff_role_cannot_change_the_list() {
    given().contentType(ContentType.JSON).body(List.of()).put(PATH).then().statusCode(403);
  }

  @Test
  @TestSecurity
  void without_login_the_list_cannot_be_changed() {
    given().contentType(ContentType.JSON).body(List.of()).put(PATH).then().statusCode(401);
  }

  @Test
  void two_saves_at_once_leave_one_of_the_two_lists() throws Exception {
    // „Нова година“ is in both lists: stored twice, it would overlap and break every later read.
    List<Map<String, String>> one =
        List.of(
            Map.of("name", "Нова година", "firstDay", "2026-01-01"),
            Map.of("name", "Студентски празник", "firstDay", "2026-12-08"));
    List<Map<String, String>> other =
        List.of(
            Map.of("name", "Нова година", "firstDay", "2026-01-01"),
            Map.of("name", "Ректорски ден", "firstDay", "2026-11-20"),
            Map.of("name", "Коледа", "firstDay", "2026-12-25"));

    for (int i = 0; i < SimultaneousSaves.PAIRS; i++) {
      SimultaneousSaves.bothAnswer200(() -> save(one), () -> save(other));

      assertThat(storedDays())
          .isIn(
              List.of("2026-01-01", "2026-12-08"),
              List.of("2026-01-01", "2026-11-20", "2026-12-25"));
    }
    given().get("/api/settings").then().statusCode(200);
  }

  @Test
  void a_refused_list_keeps_the_stored_one_and_the_next_save_works() {
    List<String> before = storedDays();
    Map<String, String> holiday = Map.of("name", "Коледа", "firstDay", "2026-12-25");

    save(List.of(holiday, holiday)).then().statusCode(400);
    assertThat(storedDays()).isEqualTo(before);

    save(List.of(holiday)).then().statusCode(200);
    assertThat(storedDays()).containsExactly("2026-12-25");
  }

  @Test
  void an_entry_over_366_days_is_refused_and_keeps_the_list() {
    List<String> before = storedDays();

    save(List.of(Map.of("name", "Ремонт", "firstDay", "2026-08-31", "lastDay", "2027-09-01")))
        .then()
        .statusCode(400)
        .body("detail", containsString("Ремонт"))
        .body("detail", containsString("най-много 366 дни"));
    assertThat(storedDays()).isEqualTo(before);

    save(List.of(Map.of("name", "Ремонт", "firstDay", "2026-08-31", "lastDay", "2027-08-31")))
        .then()
        .statusCode(200)
        .body("[0].lastDay", equalTo("2027-08-31"));
    assertThat(storedDays()).containsExactly("2026-08-31");
  }

  private static Response save(List<Map<String, String>> days) {
    return given().contentType(ContentType.JSON).body(days).put(PATH);
  }

  private static List<String> storedDays() {
    return given().get(PATH).then().statusCode(200).extract().path("firstDay");
  }

  @Test
  void a_name_has_at_most_200_characters_and_a_longer_one_keeps_the_list() {
    List<String> before = storedDays();
    for (int length : List.of(201, 300)) {
      save(List.of(Map.of("name", "Ж".repeat(length), "firstDay", "2026-12-08")))
          .then()
          .statusCode(400)
          .body("violations.field", hasItem(endsWith("[0].name")));
    }
    assertThat(storedDays()).isEqualTo(before);

    String longest = "Ж".repeat(200);
    save(List.of(Map.of("name", longest, "firstDay", "2026-12-08")))
        .then()
        .statusCode(200)
        .body("[0].name", equalTo(longest));
    assertThat(storedDays()).containsExactly("2026-12-08");
  }

  @Test
  void a_new_day_announces_the_published_and_draft_timetables_once() {
    StoredRuns.Runs runs = storedRuns.create();
    List<Map<String, String>> days =
        List.of(
            Map.of("name", "Ректорски ден", "firstDay", "2026-11-20"),
            Map.of("name", "Ваканция", "firstDay", "2026-12-21", "lastDay", "2027-01-03"));

    save(days).then().statusCode(200);
    assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(2, 2, 1, 0, 0));

    // The same list again, also in another order, is no change.
    save(days).then().statusCode(200);
    save(days.reversed()).then().statusCode(200);
    assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(2, 2, 1, 0, 0));

    save(List.of()).then().statusCode(200);
    assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(3, 3, 1, 0, 0));
  }

  @Test
  void a_refused_list_announces_no_timetable() {
    StoredRuns.Runs runs = storedRuns.create();
    Map<String, String> holiday = Map.of("name", "Коледа", "firstDay", "2026-12-25");

    save(List.of(holiday, holiday)).then().statusCode(400);
    save(List.of(Map.of("name", "Ремонт", "firstDay", "2026-08-31", "lastDay", "2027-09-01")))
        .then()
        .statusCode(400);

    assertThat(storedRuns.events(runs)).isEqualTo(StoredRuns.counts(1, 1, 1, 0, 0));
  }
}
