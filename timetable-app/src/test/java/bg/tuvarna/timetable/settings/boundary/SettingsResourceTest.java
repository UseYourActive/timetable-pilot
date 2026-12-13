package bg.tuvarna.timetable.settings.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import java.util.Map;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Settings: the first teaching day can be changed in the UI. */
@QuarkusTest
@Tag("component")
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
  void a_missing_date_is_rejected() {
    given().contentType(ContentType.JSON).body("{}").put("/api/settings").then().statusCode(400);
  }
}
