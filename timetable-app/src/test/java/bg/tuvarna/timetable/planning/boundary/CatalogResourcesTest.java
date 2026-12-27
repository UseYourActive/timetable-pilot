package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Rooms, the time grid, the served contract and health. */
@QuarkusTest
@Tag("component")
// Staff by default; the access rules per role are tested in AccessTest (Q004).
@TestSecurity(user = "maria", roles = "staff")
class CatalogResourcesTest {

  @Test
  void room_catalog_comes_from_the_flyway_seed() {
    given()
        .when()
        .get("/api/rooms")
        .then()
        .statusCode(200)
        .body("id", hasItem("608 Е"))
        .body("find { it.id == '408 ТВ' }.type", equalTo("COMPUTER_LAB"))
        .body("find { it.id == '408 ТВ' }.department", equalTo("СИТ"))
        .body("find { it.id == '608 Е' }.hasPc", equalTo(true))
        .body("find { it.id == 'Спортна зала' }.type", equalTo("SPORTS_HALL"))
        .body("id", hasItem("114 М"))
        .body("size()", org.hamcrest.Matchers.greaterThan(200));
  }

  @Test
  void time_grid_matches_the_official_layout() {
    given()
        .when()
        .get("/api/time-grid")
        .then()
        .statusCode(200)
        .body("days", hasSize(5))
        .body("days[0].label", equalTo("понеделник"))
        .body("hours", hasSize(13))
        .body("hours[0].start", equalTo("07:15"))
        .body("hours[5].end", equalTo("12:45"))
        .body("hours[5].lunchAfter", equalTo(true))
        .body("hours[6].start", equalTo("13:30"))
        .body("hours[12].end", equalTo("20:00"))
        .body("partTimeHours", hasSize(13))
        .body("partTimeHours[5].start", equalTo("12:15"))
        .body("partTimeHours[5].end", equalTo("13:00"))
        .body("partTimeHours[6].start", equalTo("13:15"))
        .body("partTimeHours[6].end", equalTo("14:00"))
        .body("partTimeHours[7].start", equalTo("14:15"))
        .body("classStartHours", contains(1, 3, 5, 7, 9, 11))
        .body("longClassStartHours", contains(1, 2, 3, 7, 8, 9, 11));
  }

  @Test
  void the_served_openapi_document_is_the_contract() {
    given()
        .when()
        .get("/q/openapi")
        .then()
        .statusCode(200)
        .body(containsString("Timetable pilot API"))
        .body(containsString("/api/timetables/{timetableId}/sheets"));
  }

  @Test
  void health_is_up() {
    given().when().get("/q/health/ready").then().statusCode(200).body("status", equalTo("UP"));
  }
}
