package bg.tuvarna.timetable.planning.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

/** Reads {@link RoomRow}s by id. */
@ApplicationScoped
class RoomRepository implements PanacheRepositoryBase<RoomRow, String> {}
