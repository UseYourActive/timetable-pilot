package bg.tuvarna.timetable.planning.entity;

import org.jspecify.annotations.Nullable;

/**
 * A room from the catalog.
 *
 * @param id canonical name, such as "608 Е" (number, space, building in Cyrillic)
 * @param type room type
 * @param capacity seats
 * @param hasProjector multimedia projector present
 * @param hasPc a computer for the teacher present
 * @param department short name of the department the room belongs to, such as "СИТ"
 */
public record Room(
    String id,
    RoomType type,
    int capacity,
    boolean hasProjector,
    boolean hasPc,
    @Nullable String department) {

  /** Shared facilities (sports halls) can host several classes at once. */
  public boolean isShared() {
    return type == RoomType.SPORTS_HALL;
  }

  @Override
  public String toString() {
    return id;
  }
}
