package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Room;
import java.util.List;

/** A room catalog without a database, for unit tests of the classes that read it. */
public final class FixedRooms {

  private FixedRooms() {}

  public static RoomCatalog of(List<Room> rooms) {
    List<Room> copy = List.copyOf(rooms);
    return new RoomCatalog(null, null) {
      @Override
      public List<Room> rooms() {
        return copy;
      }
    };
  }
}
