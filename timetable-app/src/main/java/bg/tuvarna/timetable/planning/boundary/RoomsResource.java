package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.RoomsApi;
import bg.tuvarna.timetable.api.model.Room;
import bg.tuvarna.timetable.api.model.RoomType;
import bg.tuvarna.timetable.api.model.RoomUpdate;
import bg.tuvarna.timetable.commons.boundary.ProblemMappers;
import bg.tuvarna.timetable.planning.control.RoomCatalog;
import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import jakarta.annotation.security.RolesAllowed;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.stream.Collectors;
import org.jboss.resteasy.reactive.server.ServerExceptionMapper;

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
            bg.tuvarna.timetable.planning.entity.RoomType.valueOf(
                body.getType().name()),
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

  /** The limits of the contract are checked before {@link #updateRoom}; the reason is shown. */
  @ServerExceptionMapper
  public Response outOfLimits(ConstraintViolationException e) {
    return ProblemMappers.problem(
        Response.Status.BAD_REQUEST,
        e.getConstraintViolations().stream()
            .map(RoomsResource::describe)
            .sorted()
            .collect(Collectors.joining(" ")));
  }

  private static String describe(ConstraintViolation<?> violation) {
    String path = violation.getPropertyPath().toString();
    String reason =
        switch (violation.getConstraintDescriptor().getAnnotation()) {
          case NotNull missing -> "липсва задължително поле.";
          case Min limit -> "стойността трябва да е поне " + limit.value() + ".";
          case Max limit -> "стойността трябва да е най-много " + limit.value() + ".";
          case Size limit -> "текстът може да е най-много " + limit.max() + " знака.";
          default -> violation.getMessage();
        };
    return "Грешно поле " + path.substring(path.lastIndexOf('.') + 1) + ": " + reason;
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
