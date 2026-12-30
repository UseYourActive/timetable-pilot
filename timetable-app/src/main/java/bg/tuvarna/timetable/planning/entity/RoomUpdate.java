package bg.tuvarna.timetable.planning.entity;

import org.jspecify.annotations.Nullable;

/**
 * The values staff give a room of the catalogue.
 *
 * @param type room type
 * @param capacity seats, 1 to {@value #MAX_CAPACITY}
 * @param hasProjector multimedia projector present
 * @param hasPc a computer for the teacher present
 * @param closed new runs do not use the room
 * @param closedReason why it is closed; none when the room is open or the text is blank
 */
public record RoomUpdate(
    RoomType type,
    int capacity,
    boolean hasProjector,
    boolean hasPc,
    boolean closed,
    @Nullable String closedReason) {

  /** The largest seeded room has 810 seats. */
  public static final int MAX_CAPACITY = 1000;

  public static final int MAX_REASON_LENGTH = 200;

  /**
   * Checks the values and drops a reason that has no meaning.
   *
   * @throws IllegalArgumentException when the seats or the length of the reason are out of range
   */
  public RoomUpdate {
    if (capacity < 1 || capacity > MAX_CAPACITY) {
      throw new IllegalArgumentException(
          "Местата (capacity) трябва да са от 1 до " + MAX_CAPACITY + ", а са " + capacity + ".");
    }
    if (closedReason != null && closedReason.length() > MAX_REASON_LENGTH) {
      throw new IllegalArgumentException(
          "Причината за затваряне (closedReason) може да е най-много "
              + MAX_REASON_LENGTH
              + " знака.");
    }
    closedReason =
        !closed || closedReason == null || closedReason.isBlank() ? null : closedReason.strip();
  }
}
