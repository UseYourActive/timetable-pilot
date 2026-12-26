package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.RoomsApi;
import bg.tuvarna.timetable.api.model.Room;
import bg.tuvarna.timetable.api.model.RoomType;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import jakarta.annotation.security.RolesAllowed;
import java.util.List;

/** The room catalog. */
@RolesAllowed({STAFF, ADMIN})
public class RoomsResource implements RoomsApi {

  private final RoomCatalog catalog;

  public RoomsResource(RoomCatalog catalog) {
    this.catalog = catalog;
  }

  @Override
  public List<Room> listRooms() {
    return catalog.rooms().stream()
        .map(room ->
            new Room()
                .id(room.id())
                .name(room.id())
                .capacity(room.capacity())
                .type(RoomType.fromValue(room.type().name()))
                .hasProjector(room.hasProjector())
                .hasPc(room.hasPc())
                .department(room.department()))
        .toList();
  }
}
