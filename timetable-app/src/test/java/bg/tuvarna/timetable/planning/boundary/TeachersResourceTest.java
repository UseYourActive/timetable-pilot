package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;

import bg.tuvarna.timetable.SimultaneousSaves;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Staff enter when a teacher cannot or would like to teach (F6). */
@QuarkusTest
@Tag("component")
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class TeachersResourceTest {

  private static final String TEACHER = "ДОЦ ТЕСТОВ ПРЕПОДАВАТЕЛ";

  @AfterEach
  void removeEntries() {
    put(Map.of("teacher", TEACHER, "slots", List.of())).then().statusCode(200);
  }

  @Test
  void entries_are_replaced_and_read_back_by_teacher_name() {
    put(Map.of(
            "teacher",
            " " + TEACHER + " ",
            "slots",
            List.of(
                slot("TUESDAY", 6, "UNWANTED"),
                slot("MONDAY", 1, "UNAVAILABLE"),
                slot("MONDAY", 3, "PREFERRED"))))
        .then()
        .statusCode(200)
        .body("teacher", equalTo(TEACHER))
        .body("slots", hasSize(3))
        .body("slots[0].day", equalTo("MONDAY"))
        .body("slots[0].hour", equalTo(1))
        .body("slots[0].kind", equalTo("UNAVAILABLE"));
    put(Map.of("teacher", TEACHER, "slots", List.of(slot("FRIDAY", 2, "PREFERRED"))))
        .then()
        .statusCode(200);

    given()
        .get("/api/teacher-availability")
        .then()
        .statusCode(200)
        .body("teacher", hasItem(TEACHER))
        .body("find { it.teacher == '" + TEACHER + "' }.slots", hasSize(1))
        .body("find { it.teacher == '" + TEACHER + "' }.slots[0].day", equalTo("FRIDAY"));
  }

  @Test
  void an_hour_outside_the_grid_is_refused() {
    put(Map.of("teacher", TEACHER, "slots", List.of(slot("MONDAY", 14, "UNWANTED"))))
        .then()
        .statusCode(400);
  }

  @Test
  void an_hour_out_of_range_is_named_by_its_place_in_the_body() {
    put(Map.of("teacher", TEACHER, "slots", List.of(slot("MONDAY", 99, "UNWANTED"))))
        .then()
        .statusCode(400)
        .body("detail", equalTo("Грешно поле slots[0].hour: стойността трябва да е най-много 13."));
  }

  @Test
  void two_broken_limits_are_both_named_and_sorted_by_field() {
    Map<String, Object> body =
        Map.of("teacher", "Ж".repeat(201), "slots", List.of(slot("MONDAY", 0, "UNWANTED")));
    for (int i = 0; i < 5; i++) {
      put(body)
          .then()
          .statusCode(400)
          .body(
              "detail",
              equalTo(
                  "Грешно поле slots[0].hour: стойността трябва да е поне 1. "
                      + "Грешно поле teacher: текстът може да е най-много 200 знака."));
    }
  }

  @Test
  void one_hour_entered_twice_is_refused() {
    put(Map.of(
            "teacher",
            TEACHER,
            "slots",
            List.of(slot("MONDAY", 2, "UNWANTED"), slot("MONDAY", 2, "PREFERRED"))))
        .then()
        .statusCode(400);
  }

  @Test
  void a_blank_teacher_name_is_refused() {
    put(Map.of("teacher", " ", "slots", List.of())).then().statusCode(400);
  }

  @Test
  void two_saves_at_once_leave_one_of_the_two_lists() throws Exception {
    // MONDAY 1 is in both lists: the primary key would refuse the second insert.
    Map<String, Object> one =
        Map.of(
            "teacher",
            TEACHER,
            "slots",
            List.of(slot("MONDAY", 1, "UNWANTED"), slot("MONDAY", 2, "UNWANTED")));
    Map<String, Object> other =
        Map.of(
            "teacher",
            TEACHER,
            "slots",
            List.of(
                slot("MONDAY", 1, "PREFERRED"),
                slot("MONDAY", 3, "PREFERRED"),
                slot("MONDAY", 4, "PREFERRED")));

    for (int i = 0; i < SimultaneousSaves.PAIRS; i++) {
      SimultaneousSaves.bothAnswer200(() -> put(one), () -> put(other));

      assertThat(storedSlots())
          .isIn(
              List.of("1 UNWANTED", "2 UNWANTED"),
              List.of("1 PREFERRED", "3 PREFERRED", "4 PREFERRED"));
    }
  }

  @Test
  void a_refused_list_keeps_the_stored_one_and_the_next_save_works() {
    put(Map.of("teacher", TEACHER, "slots", List.of(slot("MONDAY", 5, "UNWANTED"))))
        .then()
        .statusCode(200);

    put(Map.of(
            "teacher",
            TEACHER,
            "slots",
            List.of(slot("MONDAY", 2, "UNWANTED"), slot("MONDAY", 2, "PREFERRED"))))
        .then()
        .statusCode(400);
    assertThat(storedSlots()).containsExactly("5 UNWANTED");

    put(Map.of("teacher", TEACHER, "slots", List.of(slot("MONDAY", 6, "PREFERRED"))))
        .then()
        .statusCode(200);
    assertThat(storedSlots()).containsExactly("6 PREFERRED");
  }

  /** Hour and kind of the entries of the test teacher; all of them are on Monday. */
  private static List<String> storedSlots() {
    List<Map<String, Object>> slots =
        given()
            .get("/api/teacher-availability")
            .then()
            .statusCode(200)
            .extract()
            .path("find { it.teacher == '" + TEACHER + "' }.slots");
    return slots.stream().map(slot -> slot.get("hour") + " " + slot.get("kind")).toList();
  }

  private static Map<String, Object> slot(String day, int hour, String kind) {
    return Map.of("day", day, "hour", hour, "kind", kind);
  }

  private static io.restassured.response.Response put(Map<String, Object> body) {
    return given().contentType(ContentType.JSON).body(body).put("/api/teacher-availability");
  }

  @Test
  void a_list_with_a_gap_names_the_field_and_keeps_the_stored_one() {
    put(Map.of("teacher", TEACHER, "slots", List.of(slot("MONDAY", 5, "UNWANTED"))))
        .then()
        .statusCode(200);

    given()
        .contentType(ContentType.JSON)
        .body("{\"teacher\": \"" + TEACHER + "\", \"slots\": [null]}")
        .put("/api/teacher-availability")
        .then()
        .statusCode(400)
        .body("detail", containsString("Грешно поле slots"))
        .body("detail", containsString("null"));
    assertThat(storedSlots()).containsExactly("5 UNWANTED");
  }

  @Test
  void a_teacher_name_has_at_most_200_characters() {
    List<Map<String, Object>> slots = List.of(slot("MONDAY", 5, "UNWANTED"));
    List<String> before = storedTeachers();
    for (int length : List.of(201, 300)) {
      put(Map.of("teacher", "Ж".repeat(length), "slots", slots))
          .then()
          .statusCode(400)
          .body("violations.field", hasItem(endsWith(".teacher")));
    }
    assertThat(storedTeachers()).isEqualTo(before);

    String longest = "Ж".repeat(200);
    put(Map.of("teacher", longest, "slots", slots))
        .then()
        .statusCode(200)
        .body("teacher", equalTo(longest));
    assertThat(storedTeachers()).contains(longest);
    put(Map.of("teacher", longest, "slots", List.of())).then().statusCode(200);
  }

  private static List<String> storedTeachers() {
    return given()
        .get("/api/teacher-availability")
        .then()
        .statusCode(200)
        .extract()
        .path("teacher");
  }
}
