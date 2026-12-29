package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Room;
import java.util.List;
import java.util.function.Supplier;

/** A room catalog without a database, for unit tests of the classes that read it. */
public final class FixedRooms {

  private FixedRooms() {}

  public static RoomCatalog of(List<Room> rooms) {
    List<Room> copy = List.copyOf(rooms);
    return from(() -> copy);
  }

  /** A catalog that asks for its rooms on every read, for tests that change them. */
  public static RoomCatalog from(Supplier<List<Room>> rooms) {
    return new RoomCatalog(null, null) {
      @Override
      public List<Room> rooms() {
        return rooms.get();
      }
    };
  }

  /** The same room, closed. */
  public static Room closed(Room room) {
    return new Room(
        room.id(),
        room.type(),
        room.capacity(),
        room.hasProjector(),
        room.hasPc(),
        room.department(),
        true);
  }

  /** The rooms with this one in the place of the room with the same id. */
  public static List<Room> with(List<Room> rooms, Room changed) {
    return rooms.stream().map(room -> room.id().equals(changed.id()) ? changed : room).toList();
  }
}
