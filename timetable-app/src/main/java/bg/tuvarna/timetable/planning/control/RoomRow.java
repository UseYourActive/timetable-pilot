package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.jspecify.annotations.Nullable;

/** One row of {@code room}, the catalog seeded by Flyway (ADR 0002). Read only. */
@Entity
@Table(name = "room")
class RoomRow {

  @Id
  @Column(name = "id", length = 40)
  String id;

  @Column(name = "room_type", length = 20, nullable = false)
  String roomType;

  @Column(name = "capacity", nullable = false)
  int capacity;

  @Column(name = "has_projector", nullable = false)
  boolean hasProjector;

  @Column(name = "has_pc", nullable = false)
  boolean hasPc;

  @Column(name = "department", length = 20)
  @Nullable String department;

  /** For Hibernate. */
  protected RoomRow() {}

  RoomRow(
      String id,
      String roomType,
      int capacity,
      boolean hasProjector,
      boolean hasPc,
      @Nullable String department) {
    this.id = id;
    this.roomType = roomType;
    this.capacity = capacity;
    this.hasProjector = hasProjector;
    this.hasPc = hasPc;
    this.department = department;
  }

  /** The domain record of this row. */
  Room toRoom() {
    return new Room(id, RoomType.valueOf(roomType), capacity, hasProjector, hasPc, department);
  }
}
