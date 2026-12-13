package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/** Builds the planning problem: every class with the rooms it may use, on the fixed grid. */
public final class ProblemBuilder {

  private ProblemBuilder() {}

  /**
   * The unsolved timetable.
   *
   * @param specs the weekly classes
   * @param teachers every teacher (with fixed commitments)
   * @param rooms the room catalog
   * @param weights constraint levels and weights
   */
  public static Timetable build(
      List<LessonSpec> specs,
      Collection<Teacher> teachers,
      List<Room> rooms,
      ConstraintWeightOverrides<HardSoftScore> weights) {
    List<Lesson> lessons =
        specs.stream().map(spec -> new Lesson(spec, candidateRooms(spec, rooms))).toList();
    TreeSet<StudentGroup> groups = new TreeSet<>();
    Map<String, Teacher> allTeachers = new LinkedHashMap<>();
    teachers.forEach(teacher -> allTeachers.put(teacher.id(), teacher));
    for (LessonSpec spec : specs) {
      groups.addAll(spec.groups());
      allTeachers.putIfAbsent(spec.teacher().id(), spec.teacher());
    }
    return new Timetable(
        TimeGrid.timeslots(),
        List.copyOf(rooms),
        List.copyOf(groups),
        List.copyOf(allTeachers.values()),
        lessons,
        weights);
  }

  /**
   * The rooms the solver may try for a class: those that meet every room need (R12). When none
   * does, the named rooms or rooms of the right type, so the violation shows up in the score; when
   * even those are missing, every room.
   */
  public static List<Room> candidateRooms(LessonSpec spec, List<Room> rooms) {
    List<Room> fitting = rooms.stream().filter(spec::accepts).toList();
    if (!fitting.isEmpty()) {
      return fitting;
    }
    List<Room> named =
        rooms.stream()
            .filter(room ->
                spec.allowedRoomIds().contains(room.id())
                    || (spec.allowedRoomIds().isEmpty() && room.type() == spec.requiredRoomType()))
            .toList();
    return named.isEmpty() ? List.copyOf(rooms) : named;
  }
}
