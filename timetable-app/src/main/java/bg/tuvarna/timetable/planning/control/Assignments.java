package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonMatches;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.ArrayList;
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
                lesson.assignedRoom().id(),
                lesson.isPinned(),
                lesson.slot().date()))
        .toList();
  }

  /**
   * Places the classes of an unsolved timetable as stored. Assignments of classes or rooms that no
   * longer exist are skipped, so those classes stay unplaced. A room the class may no longer take,
   * such as a closed one (#891), becomes a candidate of that class, so the timetable can be scored.
   *
   * @return the number of assignments applied
   */
  public static int apply(Timetable timetable, List<Assignment> assignments) {
    int applied = place(timetable, assignments);
    for (Lesson lesson : timetable.getLessons()) {
      Room room = lesson.getRoom();
      if (room != null) {
        lesson.keepRoom(room);
      }
    }
    return applied;
  }

  private static int place(Timetable timetable, List<Assignment> assignments) {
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
        lesson.setTimeslot(assignment.timeslot());
        lesson.setRoom(room);
        lesson.setPinned(assignment.pinned());
        applied++;
      }
    }
    return applied;
  }

  /**
   * Prepares a re-solve (F2): places the classes as stored, keeps their pins and remembers each
   * placement as the start, so the stability rule counts the classes that move away from it. A
   * stored time or room the class may no longer use (the room catalog or the class changed since)
   * is outside the solver's value range; such a class starts unplaced and unpinned.
   *
   * @return the number of classes placed at the start
   */
  public static int startFrom(Timetable timetable, List<Assignment> assignments) {
    place(timetable, assignments);
    int placed = 0;
    for (Lesson lesson : timetable.getLessons()) {
      if (lesson.isAssigned()
          && !(lesson.getCandidateTimeslots().contains(lesson.getTimeslot())
              && lesson.getCandidateRooms().contains(lesson.getRoom()))) {
        lesson.setTimeslot(null);
        lesson.setRoom(null);
        lesson.setPinned(false);
      }
      if (lesson.isAssigned()) {
        placed++;
      }
      lesson.rememberStart();
    }
    return placed;
  }

  /**
   * The assignments of a timetable of another import for the classes recognised in the newer one,
   * under their new ids. Those of all other classes, also the part-time ones, are left out.
   */
  public static List<Assignment> translate(List<Assignment> assignments, LessonMatches matches) {
    List<Assignment> translated = new ArrayList<>();
    for (Assignment old : assignments) {
      String id = matches.newerId(old.lessonId());
      if (id != null) {
        translated.add(
            new Assignment(id, old.day(), old.startHour(), old.roomId(), old.pinned(), old.date()));
      }
    }
    return translated;
  }

  /** Classes that are no longer where the run started from. */
  public static int moved(Timetable timetable) {
    return (int) timetable.getLessons().stream().filter(Lesson::movedFromStart).count();
  }
}
