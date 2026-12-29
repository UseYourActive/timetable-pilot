package bg.tuvarna.timetable.planning.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.planning.control.ChangedRooms;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import bg.tuvarna.timetable.planning.entity.Room;
import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

/** Correcting, confirming, closing and reopening one room of the catalogue (#891). */
@QuarkusTest
@Tag("component")
@TestSecurity(user = "maria", roles = "staff")
class RoomsResourceTest {

  private static final String LAB = "408 ТВ";

  @Inject RoomCatalog catalog;
  @Inject AgroalDataSource dataSource;

  private List<CatalogRoom> before;

  @BeforeEach
  void remember() {
    before = catalog.catalogRooms();
  }

  @AfterEach
  void restore() throws SQLException {
    ChangedRooms.restore(catalog, dataSource, before);
  }

  @Test
  void every_seeded_room_is_listed_unconfirmed_and_open_with_the_values_of_the_seed() {
    List<Map<String, Object>> rooms =
        given().get("/api/rooms").then().statusCode(200).extract().path("$");

    List<Map<String, Object>> expected = new ArrayList<>();
    for (Room seeded :
        Fixtures.rooms().stream().sorted(Comparator.comparing(Room::id)).toList()) {
      Map<String, Object> room = body(seeded.type().name(), seeded.capacity());
      room.put("id", seeded.id());
      room.put("name", seeded.id());
      room.put("hasProjector", seeded.hasProjector());
      room.put("hasPc", seeded.hasPc());
      room.put("confirmed", false);
      if (seeded.department() != null) {
        room.put("department", seeded.department());
      }
      expected.add(room);
    }
    rooms.forEach(room -> room.values().removeIf(java.util.Objects::isNull));
    assertThat(rooms).hasSize(208).containsExactlyInAnyOrderElementsOf(expected);
  }

  @Test
  void corrected_seats_are_stored_confirmed_and_listed_and_a_repeat_changes_nothing_more() {
    Map<String, Object> body = body("SEMINAR_ROOM", 24);
    body.put("hasProjector", false);
    for (int i = 0; i < 2; i++) {
      put(LAB, body)
          .then()
          .statusCode(200)
          .body("id", equalTo(LAB))
          .body("capacity", equalTo(24))
          .body("type", equalTo("SEMINAR_ROOM"))
          .body("hasProjector", equalTo(false))
          .body("hasPc", equalTo(true))
          .body("department", equalTo("СИТ"))
          .body("confirmed", equalTo(true))
          .body("closed", equalTo(false))
          .body("closedReason", nullValue());
      assertThat(listed(LAB))
          .containsEntry("capacity", 24)
          .containsEntry("type", "SEMINAR_ROOM")
          .containsEntry("hasProjector", false)
          .containsEntry("confirmed", true);
    }
    List<CatalogRoom> others = new ArrayList<>(before);
    others.removeAll(catalog.catalogRooms());
    assertThat(others).as("only this room changed").hasSize(1);
  }

  @Test
  void saving_unchanged_values_confirms_the_room() {
    assertThat(listed(LAB)).containsEntry("confirmed", false);
    put(LAB, body("COMPUTER_LAB", 30)).then().statusCode(200).body("confirmed", equalTo(true));
    assertThat(listed(LAB)).containsEntry("confirmed", true).containsEntry("capacity", 30);
  }

  @Test
  void a_room_is_closed_with_a_reason_and_reopened_without_it() {
    put(LAB, closed("  ремонт до март ")).then().statusCode(200);
    assertThat(listed(LAB))
        .containsEntry("closed", true)
        .containsEntry("closedReason", "ремонт до март");

    Map<String, Object> open = body("COMPUTER_LAB", 30);
    open.put("closedReason", "ремонт до март");
    put(LAB, open)
        .then()
        .statusCode(200)
        .body("closed", equalTo(false))
        .body("closedReason", nullValue());

    put(LAB, closed("ремонт")).then().statusCode(200);
    put(LAB, body("COMPUTER_LAB", 30)).then().statusCode(200);
    assertThat(listed(LAB).get("closedReason")).isNull();
    put(LAB, closed(null)).then().statusCode(200).body("closedReason", nullValue());
  }

  @Test
  void a_blank_reason_is_stored_as_none_and_one_of_200_characters_is_kept() {
    put(LAB, closed("   "))
        .then()
        .statusCode(200)
        .body("closed", equalTo(true))
        .body("closedReason", nullValue());
    put(LAB, closed("я".repeat(200)))
        .then()
        .statusCode(200)
        .body("closedReason", equalTo("я".repeat(200)));
  }

  @ParameterizedTest
  @CsvSource({"0, поне 1.", "-1, поне 1.", "1001, най-много 1000."})
  void seats_out_of_range_are_refused(int seats, String reason) {
    refused(body("COMPUTER_LAB", seats), "Грешно поле capacity", reason);
  }

  @ParameterizedTest
  @ValueSource(ints = {1, 1000})
  void the_limits_of_the_seats_are_accepted(int seats) {
    put(LAB, body("COMPUTER_LAB", seats)).then().statusCode(200).body("capacity", equalTo(seats));
  }

  @ParameterizedTest
  @ValueSource(strings = {"type", "capacity", "hasProjector", "hasPc", "closed"})
  void a_missing_required_field_is_refused(String field) {
    Map<String, Object> body = body("COMPUTER_LAB", 24);
    body.remove(field);
    refused(body, "Грешно поле " + field, "липсва");
    body.put(field, null);
    refused(body, "Грешно поле " + field, "липсва");
  }

  @Test
  void an_unknown_type_and_a_long_reason_are_refused() {
    refused(body("GARAGE", 24), "Грешно поле type", "непозволена стойност");
    refused(closed("я".repeat(201)), "closedReason", "200");
    Map<String, Object> open = closed("я".repeat(201));
    open.put("closed", false);
    refused(open, "closedReason", "200");
  }

  @Test
  void an_unknown_room_is_not_found() {
    String detail =
        put("999 ТВ", body("COMPUTER_LAB", 24)).then().statusCode(404).extract().path("detail");
    assertThat(detail).contains("Няма зала", "999 ТВ");
  }

  /** 400 with these words in Bulgarian, and every room stays as it was. */
  private void refused(Map<String, Object> body, String... named) {
    String detail = put(LAB, body).then().statusCode(400).extract().path("detail");
    assertThat(detail).contains(named).containsPattern("[а-я]{3}");
    assertThat(catalog.catalogRooms()).isEqualTo(before);
  }

  private static Response put(String id, Map<String, Object> body) {
    return given().contentType(ContentType.JSON).body(body).put("/api/rooms/{roomId}", id);
  }

  private static Map<String, Object> listed(String id) {
    List<Map<String, Object>> rooms =
        given().get("/api/rooms").then().statusCode(200).extract().path("$");
    return rooms.stream().filter(room -> room.get("id").equals(id)).findFirst().orElseThrow();
  }

  private static Map<String, Object> body(String type, int seats) {
    return new HashMap<>(
        Map.of(
            "type", type, "capacity", seats, "hasProjector", true, "hasPc", true, "closed", false));
  }

  private static Map<String, Object> closed(@Nullable String reason) {
    Map<String, Object> body = body("COMPUTER_LAB", 30);
    body.put("closed", true);
    body.put("closedReason", reason);
    return body;
  }
}
