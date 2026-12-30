package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.RoomsApi;
import bg.tuvarna.timetable.api.model.Room;
import bg.tuvarna.timetable.api.model.RoomType;
import bg.tuvarna.timetable.api.model.RoomUpdate;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.NotFoundException;
import java.util.List;

/** The room catalog: reading, and correcting, confirming or closing one room. */
@RolesAllowed({STAFF, ADMIN})
public class RoomsResource implements RoomsApi {

  private final RoomCatalog catalog;

  public RoomsResource(RoomCatalog catalog) {
    this.catalog = catalog;
  }

  @Override
  public List<Room> listRooms() {
    return catalog.catalogRooms().stream().map(RoomsResource::dto).toList();
  }

  @Override
  public Room updateRoom(String roomId, RoomUpdate body) {
    var update =
        new bg.tuvarna.timetable.planning.entity.RoomUpdate(
            bg.tuvarna.timetable.planning.entity.RoomType.valueOf(body.getType().name()),
            body.getCapacity(),
            body.getHasProjector(),
            body.getHasPc(),
            body.getClosed(),
            body.getClosedReason());
    return catalog
        .update(roomId, update)
        .map(RoomsResource::dto)
        .orElseThrow(() -> new NotFoundException("Няма зала " + roomId));
  }

  private static Room dto(CatalogRoom entry) {
    var room = entry.room();
    return new Room()
        .id(room.id())
        .name(room.id())
        .capacity(room.capacity())
        .type(RoomType.fromValue(room.type().name()))
        .hasProjector(room.hasProjector())
        .hasPc(room.hasPc())
        .department(room.department())
        .confirmed(entry.confirmed())
        .closed(room.closed())
        .closedReason(entry.closedReason());
  }
}
