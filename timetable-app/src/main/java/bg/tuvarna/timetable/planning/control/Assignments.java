package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Converts between a solved timetable and its stored assignments. */
public final class Assignments {

  private Assignments() {}

  /** The placed classes of a timetable. */
  public static List<Assignment> of(Timetable timetable) {
    return timetable.getLessons().stream()
        .filter(Lesson::isAssigned)
        .map(lesson ->
            new Assignment(
                lesson.getId(),
                lesson.slot().day(),
                lesson.slot().startHour(),
                lesson.assignedRoom().id()))
        .toList();
  }

  /**
   * Places the classes of an unsolved timetable as stored. Assignments of classes or rooms that no
   * longer exist are skipped, so those classes stay unplaced.
   *
   * @return the number of assignments applied
   */
  public static int apply(Timetable timetable, List<Assignment> assignments) {
    Map<String, Lesson> lessons =
        timetable.getLessons().stream()
            .collect(Collectors.toMap(Lesson::getId, Function.identity()));
    Map<String, Room> rooms =
        timetable.getRooms().stream().collect(Collectors.toMap(Room::id, Function.identity()));
    int applied = 0;
    for (Assignment assignment : assignments) {
      Lesson lesson = lessons.get(assignment.lessonId());
      Room room = rooms.get(assignment.roomId());
      if (lesson != null && room != null) {
        lesson.setTimeslot(new Timeslot(assignment.day(), assignment.startHour()));
        lesson.setRoom(room);
        applied++;
      }
    }
    return applied;
  }
}
