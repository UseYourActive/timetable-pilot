package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;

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

  private static Map<String, Object> slot(String day, int hour, String kind) {
    return Map.of("day", day, "hour", hour, "kind", kind);
  }

  private static io.restassured.response.Response put(Map<String, Object> body) {
    return given().contentType(ContentType.JSON).body(body).put("/api/teacher-availability");
  }
}
