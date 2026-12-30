package bg.tuvarna.timetable.exams.entity;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.domain.solution.PlanningEntityCollectionProperty;
import ai.timefold.solver.core.api.domain.solution.PlanningScore;
import ai.timefold.solver.core.api.domain.solution.PlanningSolution;
import ai.timefold.solver.core.api.domain.solution.ProblemFactCollectionProperty;
import ai.timefold.solver.core.api.domain.solution.ProblemFactProperty;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.planning.entity.Room;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** The exam schedule of one session: the planning solution of the exam solver (ADR 0012). */
@PlanningSolution
public class ExamSchedule {

  @ProblemFactProperty private ExamSession session;
  @ProblemFactCollectionProperty private List<ExamSlot> slots;
  @ProblemFactCollectionProperty private List<Room> rooms;
  @ProblemFactCollectionProperty private List<TeacherPreference> preferences;

  /** The classes held on the exam days (E17, E18); empty when no weekly timetable is known. */
  @ProblemFactCollectionProperty private List<WeeklyClass> weeklyClasses = List.of();

  @PlanningEntityCollectionProperty private List<Exam> exams;
  private ConstraintWeightOverrides<HardSoftScore> constraintWeightOverrides;
  @PlanningScore private @Nullable HardSoftScore score;

  /** For the solver's cloning only. */
  @SuppressWarnings("NullAway.Init")
  protected ExamSchedule() {}

  public ExamSchedule(
      ExamSession session,
      List<ExamSlot> slots,
      List<Room> rooms,
      List<Exam> exams,
      ConstraintWeightOverrides<HardSoftScore> constraintWeightOverrides) {
    this(session, slots, rooms, exams, List.of(), constraintWeightOverrides);
  }

  /**
   * @param preferences the teachers' wishes about exam times (F9)
   */
  public ExamSchedule(
      ExamSession session,
      List<ExamSlot> slots,
      List<Room> rooms,
      List<Exam> exams,
      List<TeacherPreference> preferences,
      ConstraintWeightOverrides<HardSoftScore> constraintWeightOverrides) {
    this.session = session;
    this.slots = List.copyOf(slots);
    this.rooms = List.copyOf(rooms);
    this.exams = List.copyOf(exams);
    this.preferences = List.copyOf(preferences);
    this.constraintWeightOverrides = constraintWeightOverrides;
  }

  public ExamSession getSession() {
    return session;
  }

  public List<ExamSlot> getSlots() {
    return slots;
  }

  public List<Room> getRooms() {
    return rooms;
  }

  public List<TeacherPreference> getPreferences() {
    return preferences;
  }

  public List<WeeklyClass> getWeeklyClasses() {
    return weeklyClasses;
  }

  /** Plans the exams around these classes of the weekly timetable (E17, E18). */
  public void setWeeklyClasses(List<WeeklyClass> weeklyClasses) {
    this.weeklyClasses = List.copyOf(weeklyClasses);
  }

  public List<Exam> getExams() {
    return exams;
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
