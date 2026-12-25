package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Room;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.util.List;

/** The room catalog, kept in Postgres (seeded by Flyway). */
@ApplicationScoped
public class RoomCatalog {

  private final RoomRepository rows;

  RoomCatalog(RoomRepository rows) {
    this.rows = rows;
  }

  /** Every room, ordered by id. */
  @Transactional
  public List<Room> rooms() {
    return rows.listAll(Sort.by("id")).stream().map(RoomRow::toRoom).toList();
  }
}
