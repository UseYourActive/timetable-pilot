package bg.tuvarna.timetable.exams.entity;

import ai.timefold.solver.core.api.domain.entity.PlanningEntity;
import ai.timefold.solver.core.api.domain.entity.PlanningPin;
import ai.timefold.solver.core.api.domain.lookup.PlanningId;
import ai.timefold.solver.core.api.domain.valuerange.ValueRangeProvider;
import ai.timefold.solver.core.api.domain.variable.PlanningVariable;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;

/**
 * One exam sitting: the solver picks its slot and room (ADR 0012).
 *
 * <p>A group whose subgroup is empty stands for the whole group, so it shares students with each of
 * its subgroups.
 */
@PlanningEntity
public class Exam {

  /** Academic hour and break, in minutes. */
  private static final int HOUR = 45;

  private static final int BREAK = 15;

  @PlanningId private String id;
  private String discipline;
  private List<StudentGroup> groups;
  private List<String> examiners;
  private int students;
  private int durationHours;
  private @Nullable RoomType roomType;
  private Set<String> allowedRooms;
  private String sitting;
  private ExamKind kind;
  private @Nullable String regularId;
  private List<ExamSlot> candidateSlots;
  private List<Room> candidateRooms;
  private boolean pinned;

  @PlanningVariable(valueRangeProviderRefs = "candidateSlots")
  private @Nullable ExamSlot slot;

  @PlanningVariable(valueRangeProviderRefs = "candidateRooms")
  private @Nullable Room room;

  /** Where the run started this exam from an earlier schedule; empty when it had no start (E19). */
  private @Nullable ExamSlot startSlot;

  private @Nullable Room startRoom;

  /** Where the earlier schedule had this exam, also when that place is not allowed any more. */
  private @Nullable ExamPlacement oldPlace;

  /** For the solver's cloning only. */
  @SuppressWarnings("NullAway.Init")
  protected Exam() {}

  /**
   * An unplaced exam.
   *
   * @param id unique id
   * @param discipline discipline name
   * @param groups the groups that sit it; empty for a full-time resit, which is planned per teacher
   * @param examiners the examiners, all busy for the whole exam
   * @param students expected sitters
   * @param durationHours academic hours
   * @param roomType the room type needed, or null for any room
   * @param allowedRooms room ids allowed; empty means any room of the type
   * @param sitting exams with the same sitting are one exam in several rooms
   * @param kind regular exam or resit
   * @param regularId for a resit, the id of its regular exam in the same plan, or null
   * @param candidateSlots the slots it may take
   * @param candidateRooms the rooms it may take
   */
  @SuppressWarnings("TooManyParameters")
  public Exam(
      String id,
      String discipline,
      List<StudentGroup> groups,
      List<String> examiners,
      int students,
      int durationHours,
      @Nullable RoomType roomType,
      Set<String> allowedRooms,
      String sitting,
      ExamKind kind,
      @Nullable String regularId,
      List<ExamSlot> candidateSlots,
      List<Room> candidateRooms) {
    this.id = id;
    this.discipline = discipline;
    this.groups = List.copyOf(groups);
    this.examiners = List.copyOf(examiners);
    this.students = students;
    this.durationHours = durationHours;
    this.roomType = roomType;
    this.allowedRooms = Set.copyOf(allowedRooms);
    this.sitting = sitting;
    this.kind = kind;
    this.regularId = regularId;
    this.candidateSlots = List.copyOf(candidateSlots);
    this.candidateRooms = List.copyOf(candidateRooms);
  }

  /** Places the exam; with {@code pinned} the solver keeps it there (rule E10). */
  public Exam place(@Nullable ExamSlot slot, @Nullable Room room, boolean pinned) {
    this.slot = slot;
    this.room = room;
    this.pinned = pinned;
    return this;
  }

  /**
   * Makes a slot of an already stored schedule a candidate when it is none, such as one that ends
   * after 20:00 (#539): the solver's scoring accepts a placed exam only on a candidate.
   */
  public void keepSlot(ExamSlot stored) {
    if (!candidateSlots.contains(stored)) {
      candidateSlots = Stream.concat(candidateSlots.stream(), Stream.of(stored)).toList();
    }
  }

  /**
   * Makes the room of an already stored schedule a candidate when it is none, such as one that was
   * closed or got fewer seats since, for the same reason as {@link #keepSlot}.
   */
  public void keepRoom(Room stored) {
    if (!candidateRooms.contains(stored)) {
      candidateRooms = Stream.concat(candidateRooms.stream(), Stream.of(stored)).toList();
    }
  }

  /**
   * Remembers the current slot and room as the place the run started from, so rule E19 can see that
   * the exam left it. An exam without a slot or room has no start.
   */
  public void rememberStart() {
    boolean placed = slot != null && room != null;
    this.startSlot = placed ? slot : null;
    this.startRoom = placed ? room : null;
  }

  /** True when the run started with this exam placed and it no longer has that slot and room. */
  public boolean movedFromStart() {
    ExamSlot before = startSlot;
    return before != null && (!before.equals(slot) || !Objects.equals(startRoom, room));
  }

  /** Remembers where the earlier schedule had this exam; it need not be allowed any more. */
  public void rememberOldPlace(ExamPlacement place) {
    this.oldPlace = place;
  }

  /**
   * True when an earlier schedule had this exam placed and its date, hour or room is another one
   * now. Days are compared by date, because a closed day changes the numbers of the later ones.
   */
  public boolean movedFromOldPlace() {
    ExamPlacement old = oldPlace;
    if (old == null) {
      return false;
    }
    return slot == null
        || room == null
        || !old.date().equals(slot.date())
        || !old.start().equals(slot.start())
        || !old.roomId().equals(room.id());
  }

  /** Length in minutes: academic hours with the breaks between them. */
  public static int minutes(int durationHours) {
    return durationHours * HOUR + (durationHours - 1) * BREAK;
  }

  public String getId() {
    return id;
  }

  public String getDiscipline() {
    return discipline;
  }

  public List<StudentGroup> getGroups() {
    return groups;
  }

  public List<String> getExaminers() {
    return examiners;
  }

  public int getStudents() {
    return students;
  }

  public int getDurationHours() {
    return durationHours;
  }

  public @Nullable RoomType getRoomType() {
    return roomType;
  }

  public Set<String> getAllowedRooms() {
    return allowedRooms;
  }

  public String getSitting() {
    return sitting;
  }

  public ExamKind getKind() {
    return kind;
  }

  public @Nullable String getRegularId() {
    return regularId;
  }

  @PlanningPin
  public boolean isPinned() {
    return pinned;
  }

  @ValueRangeProvider(id = "candidateSlots")
  public List<ExamSlot> getCandidateSlots() {
    return candidateSlots;
  }

  @ValueRangeProvider(id = "candidateRooms")
  public List<Room> getCandidateRooms() {
    return candidateRooms;
  }

  public @Nullable ExamSlot getSlot() {
    return slot;
  }

  public void setSlot(@Nullable ExamSlot slot) {
    this.slot = slot;
  }

  public @Nullable Room getRoom() {
    return room;
  }

  public void setRoom(@Nullable Room room) {
    this.room = room;
  }

  /** The slot; only for exams known to be placed. */
  public ExamSlot assignedSlot() {
    return Objects.requireNonNull(slot, "exam has no slot");
  }

  /** The room; only for exams known to have one. */
  public Room assignedRoom() {
    return Objects.requireNonNull(room, "exam has no room");
  }

  /** Start in minutes after midnight; only for placed exams. */
  public int startMinute() {
    return assignedSlot().startMinute();
  }

  /** End in minutes after midnight; only for placed exams. */
  public int endMinute() {
    return startMinute() + minutes(durationHours);
  }

  /** Minutes both exams run at once, 0 when they are on different days or do not overlap. */
  public int overlapMinutes(Exam other) {
    if (slot == null || other.slot == null || !slot.date().equals(other.slot.date())) {
      return 0;
    }
    return Math.max(
        0, Math.min(endMinute(), other.endMinute()) - Math.max(startMinute(), other.startMinute()));
  }

  /** True when the exams have a student in common: a common group, or a group and its subgroup. */
  public boolean sharesStudentsWith(Exam other) {
    for (StudentGroup mine : groups) {
      for (StudentGroup theirs : other.groups) {
        if (mine.cohortKey().equals(theirs.cohortKey())
            && (mine.subgroup().isEmpty()
                || theirs.subgroup().isEmpty()
                || mine.subgroup().equals(theirs.subgroup()))) {
          return true;
        }
      }
    }
    return false;
  }

  /** True when an examiner sits on both exams. */
  public boolean sharesExaminerWith(Exam other) {
    return examiners.stream().anyMatch(other.examiners::contains);
  }

  @Override
  public String toString() {
    return discipline + " (" + id + ")";
  }
}
