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
   * Moves one class; the time or room that is not given stays as it was. The new room and start
   * time must be among the class's candidates (the solver's value ranges: rooms of a fitting type
   * and start times inside the grid); every other rule is then reported as broken, not refused.
   *
   * @return the moved class
   * @throws IllegalArgumentException when the class, room or start time does not exist, or an
   *     unplaced class is given only a time or only a room, or the class is part-time (moving
   *     part-time classes by hand is not supported); the timetable is unchanged then
   */
  public static Lesson apply(Timetable timetable, Move move) {
    Lesson lesson =
        timetable.getLessons().stream()
            .filter(candidate -> candidate.getId().equals(move.lessonId()))
            .findFirst()
            .orElseThrow(() ->
                new IllegalArgumentException("Няма занятие " + move.lessonId() + " в разписа"));
    if (isPartTime(lesson)) {
      throw new IllegalArgumentException(
          "Задочните занятия не се местят ръчно: сменете периода и генерирайте отново (R9)");
    }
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
    if (!lesson.getCandidateTimeslots().contains(slot)) {
      throw new IllegalArgumentException(
          "Занятието не може да започне в "
              + slot
              + ": не е допустим начален час за занятие от "
              + lesson.getHours()
              + " учебни часа (R1)");
    }
    Room room = lesson.getRoom();
    String roomId = move.roomId();
    if (roomId != null) {
      room =
          timetable.getRooms().stream()
              .filter(candidate -> candidate.id().equals(roomId))
              .findFirst()
              .orElseThrow(() -> new IllegalArgumentException("Няма зала " + roomId));
      if (!lesson.getCandidateRooms().contains(room)) {
        throw new IllegalArgumentException(
            "Зала "
                + roomId
                + " не отговаря на нуждите на занятието (R12: тип, капацитет, заявка)");
      }
    }
    if (room == null) {
      throw new IllegalArgumentException("Занятието не е разпределено: посочете зала");
    }
    lesson.setTimeslot(slot);
    lesson.setRoom(room);
    return lesson;
  }

  /** A part-time class, placed on a date or with dates as candidates (R9). */
  private static boolean isPartTime(Lesson lesson) {
    Timeslot slot = lesson.getTimeslot();
    if (slot != null) {
      return slot.isDated();
    }
    return lesson.getCandidateTimeslots().stream().anyMatch(Timeslot::isDated);
  }
}
