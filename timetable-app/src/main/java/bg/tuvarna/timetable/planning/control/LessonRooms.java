package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomChoice;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/** The rooms a class can be given by hand, and which of them are free at a time (F2, F5, F15). */
public final class LessonRooms {

  private static final Comparator<RoomChoice> FREE_FIRST_THEN_BY_ID =
      Comparator.comparing(RoomChoice::free).reversed().thenComparing(choice -> choice.room().id());

  private LessonRooms() {}

  /**
   * The candidate rooms of a weekly class, the free ones first and each part sorted by id. A room
   * is taken when another placed class that has it would meet the class there, as in the rule for
   * room conflicts (R10); a shared room is always free. A closed room is not offered, also not to a
   * class that is still in it (#891). The timetable stays unchanged.
   *
   * @throws IllegalArgumentException when the class does not exist or is part-time, or may not
   *     start at that time (R1)
   */
  public static List<RoomChoice> at(Timetable timetable, String lessonId, Timeslot slot) {
    Lesson lesson = Moves.weeklyLesson(timetable, lessonId);
    Moves.requireStart(timetable, lesson, slot);
    Lesson placed = new Lesson(lesson.getSpec(), lesson.getCandidateRooms());
    placed.setTimeslot(slot);
    Set<Room> taken =
        timetable.getLessons().stream()
            .filter(other -> other != lesson && other.isAssigned() && placed.clashesWith(other))
            .map(Lesson::assignedRoom)
            .collect(Collectors.toSet());
    return Room.open(lesson.getCandidateRooms()).stream()
        .map(room -> new RoomChoice(room, room.isShared() || !taken.contains(room)))
        .sorted(FREE_FIRST_THEN_BY_ID)
        .toList();
  }
}
