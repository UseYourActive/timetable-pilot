package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomUpdate;
import bg.tuvarna.timetable.planning.entity.RoomsChanged;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Event;
import jakarta.transaction.Transactional;
import java.util.List;
import java.util.Optional;

/** The room catalog, kept in Postgres: seeded by Flyway, corrected by staff (ADR 0002). */
@ApplicationScoped
public class RoomCatalog {

  private final RoomRepository rows;
  private final Event<RoomsChanged> changed;

  RoomCatalog(RoomRepository rows, Event<RoomsChanged> changed) {
    this.rows = rows;
    this.changed = changed;
  }

  /** Every room, closed ones too, ordered by id. */
  @Transactional
  public List<Room> rooms() {
    return rows.listAll(Sort.by("id")).stream().map(RoomRow::toRoom).toList();
  }

  /** Every room with what staff noted about it, ordered by id. */
  @Transactional
  public List<CatalogRoom> catalogRooms() {
    return rows.listAll(Sort.by("id")).stream().map(RoomRow::toCatalogRoom).toList();
  }

  /**
   * Stores the values of a room and marks it as confirmed, also when no value changed.
   *
   * @return the room after the change, or empty when there is no such room
   */
  @Transactional
  public Optional<CatalogRoom> update(String id, RoomUpdate update) {
    return rows.findByIdOptional(id)
        .map(row -> {
          Room before = row.toRoom();
          row.update(update);
          if (!row.toRoom().equals(before)) {
            changed.fire(new RoomsChanged());
          }
          return row.toCatalogRoom();
        });
  }
}
