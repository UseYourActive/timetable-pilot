package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.domain.solution.PlanningEntityCollectionProperty;
import ai.timefold.solver.core.api.domain.solution.PlanningScore;
import ai.timefold.solver.core.api.domain.solution.PlanningSolution;
import ai.timefold.solver.core.api.domain.solution.ProblemFactCollectionProperty;
import ai.timefold.solver.core.api.domain.valuerange.ValueRangeProvider;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** The planning problem and its solution: every weekly class with its timeslot and room. */
@PlanningSolution
public class Timetable {

  @ProblemFactCollectionProperty @ValueRangeProvider private List<Timeslot> timeslots;

  @ProblemFactCollectionProperty private List<Room> rooms;

  @ProblemFactCollectionProperty private List<StudentGroup> studentGroups;

  @ProblemFactCollectionProperty private List<Teacher> teachers;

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
