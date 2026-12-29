package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.RoomUpdate;
import io.agroal.api.AgroalDataSource;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/**
 * The catalog read through Panache returns exactly what a plain SQL query over the table returns.
 */
@QuarkusTest
@Tag("component")
class RoomCatalogTest {

  @Inject RoomCatalog catalog;
  @Inject AgroalDataSource dataSource;

  @Test
  void returns_the_same_rooms_as_the_former_query_with_type_capacity_and_equipment()
      throws SQLException {
    List<Room> before = new ArrayList<>();
    try (Connection connection = dataSource.getConnection();
        Statement statement = connection.createStatement();
        ResultSet r =
            statement.executeQuery(
                "SELECT id, room_type, capacity, has_projector, has_pc, department, closed"
                    + " FROM room ORDER BY id")) {
      while (r.next()) {
        before.add(
            new Room(
                r.getString("id"),
                RoomType.valueOf(r.getString("room_type")),
                r.getInt("capacity"),
                r.getBoolean("has_projector"),
                r.getBoolean("has_pc"),
                r.getString("department"),
                r.getBoolean("closed")));
      }
    }

    List<Room> rooms = catalog.rooms();

    assertThat(rooms).isNotEmpty().containsExactlyElementsOf(before);
    assertThat(rooms)
        .contains(new Room("408 ТВ", RoomType.COMPUTER_LAB, 30, true, true, "СИТ"))
        .contains(new Room("608 Е", RoomType.LECTURE_HALL, 200, true, true, null));
  }

  @Test
  void a_saved_room_is_read_back_with_its_reason_and_an_unknown_one_is_empty() throws SQLException {
    List<CatalogRoom> before = catalog.catalogRooms();
    try {
      RoomUpdate update =
          new RoomUpdate(RoomType.SEMINAR_ROOM, 24, false, false, true, " ремонт ");
      CatalogRoom expected =
          new CatalogRoom(
              new Room("408 ТВ", RoomType.SEMINAR_ROOM, 24, false, false, "СИТ", true),
              true,
              "ремонт");

      assertThat(catalog.update("408 ТВ", update)).contains(expected);

      assertThat(catalog.catalogRooms()).hasSameSizeAs(before).contains(expected);
      assertThat(catalog.rooms()).contains(expected.room());
      assertThat(catalog.update("няма такава", update)).isEmpty();
    } finally {
      ChangedRooms.restore(catalog, dataSource, before);
    }
    assertThat(catalog.catalogRooms()).isEqualTo(before);
  }
}
