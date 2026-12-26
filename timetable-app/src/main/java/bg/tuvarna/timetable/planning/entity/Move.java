package bg.tuvarna.timetable.planning.entity;

import org.jspecify.annotations.Nullable;

/**
 * One class moved by hand (F2, F15).
 *
 * @param lessonId the class
 * @param timeslot the new day and start hour, or empty to keep them
 * @param roomId the new room, or empty to keep it
 * @param version the version of the timetable the editor loaded
 */
public record Move(
    String lessonId, @Nullable Timeslot timeslot, @Nullable String roomId, int version) {

  public Move {
    if (timeslot == null && roomId == null) {
      throw new IllegalArgumentException("Посочете нов ден и час, нова зала или и двете");
    }
  }
}
