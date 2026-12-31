package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.domain.solution.PlanningEntityCollectionProperty;
import ai.timefold.solver.core.api.domain.solution.PlanningScore;
import ai.timefold.solver.core.api.domain.solution.PlanningSolution;
import ai.timefold.solver.core.api.domain.solution.ProblemFactCollectionProperty;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** The planning problem and its solution: every weekly class with its timeslot and room. */
@PlanningSolution
public class Timetable {

  @ProblemFactCollectionProperty private List<Timeslot> timeslots;

  @ProblemFactCollectionProperty private List<Room> rooms;

  @ProblemFactCollectionProperty private List<StudentGroup> studentGroups;

  @ProblemFactCollectionProperty private List<Teacher> teachers;

  @ProblemFactCollectionProperty private List<ExerciseGroup> exerciseGroups;

  /** The part-time period (R9): one entry when the run plans part-time classes, else none. */
  @ProblemFactCollectionProperty private List<PartTimePeriod> partTimePeriods = List.of();

  /** The daily-hours limits of R6: always exactly one entry, the default when nothing is set. */
  @ProblemFactCollectionProperty
  private List<DailyHoursLimits> dailyHoursLimits = List.of(DailyHoursLimits.DEFAULT);

  /** The daily limit of a teacher (R20): always exactly one entry, 8 hours when nothing is set. */
  @ProblemFactCollectionProperty
  private List<TeacherHoursLimit> teacherHoursLimits = List.of(TeacherHoursLimit.DEFAULT);

  @PlanningEntityCollectionProperty private List<Lesson> lessons;

  private ConstraintWeightOverrides<HardSoftScore> constraintWeightOverrides;

  @PlanningScore private @Nullable HardSoftScore score;

  /** For the solver's cloning only. */
  @SuppressWarnings("NullAway.Init")
  protected Timetable() {}

  public Timetable(
      List<Timeslot> timeslots,
      List<Room> rooms,
      List<StudentGroup> studentGroups,
      List<Teacher> teachers,
      List<Lesson> lessons,
      ConstraintWeightOverrides<HardSoftScore> constraintWeightOverrides) {
    this.timeslots = timeslots;
    this.rooms = rooms;
    this.studentGroups = studentGroups;
    this.teachers = teachers;
    this.lessons = lessons;
    this.constraintWeightOverrides = constraintWeightOverrides;
    this.exerciseGroups =
        lessons.stream()
            .filter(lesson -> lesson.getType() != LessonType.LECTURE)
            .flatMap(lesson -> lesson.getGroups().stream())
            .distinct()
            .map(ExerciseGroup::new)
            .toList();
  }

  public List<Timeslot> getTimeslots() {
    return timeslots;
  }

  public List<Room> getRooms() {
    return rooms;
  }

  public List<StudentGroup> getStudentGroups() {
    return studentGroups;
  }

  public List<Teacher> getTeachers() {
    return teachers;
  }

  /** Subgroups with at least one class other than a lecture (R7 applies to them). */
  public List<ExerciseGroup> getExerciseGroups() {
    return exerciseGroups;
  }

  public List<PartTimePeriod> getPartTimePeriods() {
    return partTimePeriods;
  }

  public void setPartTimePeriods(List<PartTimePeriod> partTimePeriods) {
    this.partTimePeriods = List.copyOf(partTimePeriods);
  }

  public List<DailyHoursLimits> getDailyHoursLimits() {
    return dailyHoursLimits;
  }

  /** The limits R6 applies (#21). */
  public DailyHoursLimits dailyHours() {
    return dailyHoursLimits.getFirst();
  }

  public void setDailyHoursLimits(DailyHoursLimits limits) {
    this.dailyHoursLimits = List.of(limits);
  }

  public List<TeacherHoursLimit> getTeacherHoursLimits() {
    return teacherHoursLimits;
  }

  /** The limit R20 applies (#996). */
  public TeacherHoursLimit teacherHours() {
    return teacherHoursLimits.getFirst();
  }

  public void setTeacherHoursLimit(TeacherHoursLimit limit) {
    this.teacherHoursLimits = List.of(limit);
  }

  public List<Lesson> getLessons() {
    return lessons;
  }

  public ConstraintWeightOverrides<HardSoftScore> getConstraintWeightOverrides() {
    return constraintWeightOverrides;
  }

  public void setConstraintWeightOverrides(
      ConstraintWeightOverrides<HardSoftScore> constraintWeightOverrides) {
    this.constraintWeightOverrides = constraintWeightOverrides;
  }

  public @Nullable HardSoftScore getScore() {
    return score;
  }

  public void setScore(@Nullable HardSoftScore score) {
    this.score = score;
  }
}
