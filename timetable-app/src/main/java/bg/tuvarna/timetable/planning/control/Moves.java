package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Move;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;

/** Applies a class moved by hand to a loaded timetable (F2, F15). */
public final class Moves {

  private Moves() {}

  /**
   * Moves one class; the time or room that is not given stays as it was. Any room and start time
   * of the grid is accepted: the rules then report what the move breaks.
   *
   * @return the moved class
   * @throws IllegalArgumentException when the class, room or start time does not exist, or an
   *     unplaced class is given only a time or only a room; the timetable is unchanged then
   */
  public static Lesson apply(Timetable timetable, Move move) {
    Lesson lesson =
        timetable.getLessons().stream()
            .filter(candidate -> candidate.getId().equals(move.lessonId()))
            .findFirst()
            .orElseThrow(() ->
                new IllegalArgumentException("Няма занятие " + move.lessonId() + " в разписа"));
    Timeslot slot = move.timeslot() == null ? lesson.getTimeslot() : move.timeslot();
    if (slot == null) {
      throw new IllegalArgumentException("Занятието не е разпределено: посочете ден и начален час");
    }
    if (!timetable.getTimeslots().contains(slot)) {
      throw new IllegalArgumentException(
          "Няма начален час "
              + slot.startHour()
              + " в "
              + TimeGrid.dayLabel(slot.day())
              + " в учебната седмица");
    }
    Room room = lesson.getRoom();
    String roomId = move.roomId();
    if (roomId != null) {
      room =
          timetable.getRooms().stream()
              .filter(candidate -> candidate.id().equals(roomId))
              .findFirst()
              .orElseThrow(() -> new IllegalArgumentException("Няма зала " + roomId));
    }
    if (room == null) {
      throw new IllegalArgumentException("Занятието не е разпределено: посочете зала");
    }
    lesson.setTimeslot(slot);
    lesson.setRoom(room);
    return lesson;
  }
}
