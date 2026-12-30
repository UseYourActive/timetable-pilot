package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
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
   * The unsolved timetable with part-time classes too (R9, ADR 0015): they go on the dates of the
   * period, Monday to Saturday without holidays, in the blocks of the part-time grid. Full-time and
   * part-time classes are in one solution, so a teacher or room shared by both cannot clash.
   *
   * @param specs the weekly (full-time) classes
   * @param partTimeSpecs the part-time classes
   * @param period the dates staff chose for part-time study
   * @param absences the teachers' one-off commitments; part-time classes avoid them (R11)
   * @param teachers every teacher (with fixed commitments)
   * @param rooms the room catalog
   * @param weights constraint levels and weights
   */
  public static Timetable build(
      List<LessonSpec> specs,
      List<LessonSpec> partTimeSpecs,
      PartTimePeriod period,
      List<DatedAbsence> absences,
      Collection<Teacher> teachers,
      List<Room> rooms,
      ConstraintWeightOverrides<HardSoftScore> weights) {
    Timetable weekly =
        build(
            java.util.stream.Stream.concat(specs.stream(), partTimeSpecs.stream())
                .map(spec -> spec.withTeacher(spec.teacher().withAbsences(absences)))
                .toList(),
            teachers.stream().map(teacher -> teacher.withAbsences(absences)).toList(),
            rooms,
            weights);
    java.util.Set<String> partTimeIds =
        partTimeSpecs.stream().map(LessonSpec::id).collect(java.util.stream.Collectors.toSet());
    List<Lesson> lessons =
        weekly.getLessons().stream()
            .map(lesson -> partTimeIds.contains(lesson.getId()) ? partTime(lesson, period) : lesson)
            .toList();
    List<Timeslot> timeslots =
        java.util.stream.Stream.concat(
                TimeGrid.timeslots().stream(),
                lessons.stream()
                    .filter(lesson -> partTimeIds.contains(lesson.getId()))
                    .flatMap(lesson -> lesson.getCandidateTimeslots().stream()))
            .distinct()
            .toList();
    Timetable timetable =
        new Timetable(
            timeslots,
            weekly.getRooms(),
            weekly.getStudentGroups(),
            weekly.getTeachers(),
            lessons,
            weights);
    timetable.setPartTimePeriods(List.of(period));
    return timetable;
  }

  private static Lesson partTime(Lesson weekly, PartTimePeriod period) {
    Lesson lesson =
        new Lesson(
            weekly.getSpec(), weekly.getCandidateRooms(), period.timeslots(weekly.getHours()));
    lesson.setTermStart(period.termStart());
    return lesson;
  }

  /**
   * The rooms the solver may try for a class: those that meet every room need (R12). When none
   * does, the named rooms or rooms of the right type, so the violation shows up in the score; when
   * even those are missing, every room. Closed rooms are left out of every step.
   */
  public static List<Room> candidateRooms(LessonSpec spec, List<Room> catalog) {
    List<Room> rooms = Room.open(catalog);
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
    return named.isEmpty() ? rooms : named;
  }
}
