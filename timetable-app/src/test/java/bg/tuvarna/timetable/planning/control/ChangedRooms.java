package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomUpdate;
import io.agroal.api.AgroalDataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.List;

/**
 * Puts the rooms a component test changed back as they were: the tests share one database, and
 * others read the seeded values.
 */
public final class ChangedRooms {

  private ChangedRooms() {}

  /** Restores every room that differs from {@code before}, and drops what is kept in memory. */
  public static void restore(
      RoomCatalog catalog, AgroalDataSource dataSource, List<CatalogRoom> before)
      throws SQLException {
    List<CatalogRoom> now = catalog.catalogRooms();
    for (CatalogRoom old : before) {
      if (now.contains(old)) {
        continue;
      }
      Room room = old.room();
      // Through the catalog, so the imports and sheets in memory are forgotten too.
      catalog.update(
          room.id(),
          new RoomUpdate(
              room.type(),
              room.capacity(),
              room.hasProjector(),
              room.hasPc(),
              room.closed(),
              old.closedReason()));
      try (Connection connection = dataSource.getConnection();
          PreparedStatement statement =
              connection.prepareStatement("UPDATE room SET confirmed = ? WHERE id = ?")) {
        statement.setBoolean(1, old.confirmed());
        statement.setString(2, room.id());
        statement.executeUpdate();
      }
    }
  }
}
