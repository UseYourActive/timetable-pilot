package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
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
                "SELECT id, room_type, capacity, has_projector, has_pc, department"
                    + " FROM room ORDER BY id")) {
      while (r.next()) {
        before.add(
            new Room(
                r.getString("id"),
                RoomType.valueOf(r.getString("room_type")),
                r.getInt("capacity"),
                r.getBoolean("has_projector"),
                r.getBoolean("has_pc"),
                r.getString("department")));
      }
    }

    List<Room> rooms = catalog.rooms();

    assertThat(rooms).isNotEmpty().containsExactlyElementsOf(before);
    assertThat(rooms)
        .contains(new Room("408 ТВ", RoomType.COMPUTER_LAB, 30, true, true, "СИТ"))
        .contains(new Room("608 Е", RoomType.LECTURE_HALL, 200, true, true, null));
  }
}
