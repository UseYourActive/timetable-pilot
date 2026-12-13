package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.db.Tables.ROOM;

import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.List;
import org.jooq.DSLContext;

/** The room catalog, kept in Postgres (seeded by Flyway). */
@ApplicationScoped
public class RoomCatalog {

  private final DSLContext dsl;

  public RoomCatalog(DSLContext dsl) {
    this.dsl = dsl;
  }

  /** Every room, ordered by id. */
  public List<Room> rooms() {
    return dsl.selectFrom(ROOM)
        .orderBy(ROOM.ID)
        .fetch(r ->
            new Room(
                r.getId(),
                RoomType.valueOf(r.getRoomType()),
                r.getCapacity(),
                r.getHasProjector(),
                r.getHasPc(),
                r.getDepartment()));
  }
}
