package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.CatalogRoom;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.RoomUpdate;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.jspecify.annotations.Nullable;

/** One row of {@code room}, the catalog seeded by Flyway and corrected by staff (ADR 0002). */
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

  @Column(name = "confirmed", nullable = false)
  boolean confirmed;

  @Column(name = "closed", nullable = false)
  boolean closed;

  @Column(name = "closed_reason", length = 200)
  @Nullable String closedReason;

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
    return new Room(
        id, RoomType.valueOf(roomType), capacity, hasProjector, hasPc, department, closed);
  }

  /** The domain record with what only staff need. */
  CatalogRoom toCatalogRoom() {
    return new CatalogRoom(toRoom(), confirmed, closedReason);
  }

  /** Takes the values staff entered; whoever saves a room has checked it. */
  void update(RoomUpdate update) {
    roomType = update.type().name();
    capacity = update.capacity();
    hasProjector = update.hasProjector();
    hasPc = update.hasPc();
    closed = update.closed();
    closedReason = update.closedReason();
    confirmed = true;
  }
}
