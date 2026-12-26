package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.domain.entity.PlanningEntity;
import ai.timefold.solver.core.api.domain.entity.PlanningPin;
import ai.timefold.solver.core.api.domain.lookup.PlanningId;
import ai.timefold.solver.core.api.domain.valuerange.ValueRangeProvider;
import ai.timefold.solver.core.api.domain.variable.PlanningVariable;
import java.time.DayOfWeek;
import java.util.List;
import java.util.Objects;
import org.jspecify.annotations.Nullable;

/** One weekly class to place: the solver picks its timeslot and room. */
@PlanningEntity
public class Lesson {

  @PlanningId private String id;
  private LessonSpec spec;
  private List<Room> candidateRooms;
  private List<Timeslot> candidateTimeslots;

  @PlanningVariable(valueRangeProviderRefs = "candidateTimeslots")
  private @Nullable Timeslot timeslot;

  @PlanningVariable(valueRangeProviderRefs = "candidateRooms")
  private @Nullable Room room;

  /** Fixed by staff: the solver never changes its time or room (F2). */
  @PlanningPin private boolean pinned;

  /** Where the class was in the timetable a re-solve started from; empty in a fresh run. */
  private @Nullable Timeslot startTimeslot;

  private @Nullable Room startRoom;

  /** For the solver's cloning only. */
  @SuppressWarnings("NullAway.Init")
  protected Lesson() {}

  /**
   * A new, unplaced class.
   *
   * @param spec the fixed facts
   * @param candidateRooms the rooms the solver may choose from
   */
  public Lesson(LessonSpec spec, List<Room> candidateRooms) {
    this.id = spec.id();
    this.spec = spec;
    this.candidateRooms = List.copyOf(candidateRooms);
    this.candidateTimeslots = TimeGrid.timeslots(spec.hours());
  }

  /** A placed class. */
  public Lesson(LessonSpec spec, List<Room> candidateRooms, Timeslot timeslot, Room room) {
    this(spec, candidateRooms);
    this.timeslot = timeslot;
    this.room = room;
  }

  public String getId() {
    return id;
  }

  public LessonSpec getSpec() {
    return spec;
  }

  @ValueRangeProvider(id = "candidateRooms")
  public List<Room> getCandidateRooms() {
    return candidateRooms;
  }

  /** Start times allowed for the class's length (R1). */
  @ValueRangeProvider(id = "candidateTimeslots")
  public List<Timeslot> getCandidateTimeslots() {
    return candidateTimeslots;
  }

  public @Nullable Timeslot getTimeslot() {
    return timeslot;
  }

  public void setTimeslot(@Nullable Timeslot timeslot) {
    this.timeslot = timeslot;
  }

  public @Nullable Room getRoom() {
    return room;
  }

  public void setRoom(@Nullable Room room) {
    this.room = room;
  }

  public boolean isPinned() {
    return pinned;
  }

  public void setPinned(boolean pinned) {
    this.pinned = pinned;
  }

  /** The time the class had when the run started from an existing timetable, if it had one. */
  public @Nullable Timeslot getStartTimeslot() {
    return startTimeslot;
  }

  /** The room the class had when the run started from an existing timetable, if it had one. */
  public @Nullable Room getStartRoom() {
    return startRoom;
  }

  /**
   * Remembers the current time and room as the place the run started from, so the stability rule
   * can count a class that moved away from it.
   */
  public void rememberStart() {
    this.startTimeslot = timeslot;
    this.startRoom = room;
  }

  /**
   * True when the run started from an existing timetable that had this class placed, and the class
   * no longer has that time and room.
   */
  public boolean movedFromStart() {
    Timeslot before = startTimeslot;
    return before != null && (!before.equals(timeslot) || !Objects.equals(startRoom, room));
  }

  public boolean isAssigned() {
    return timeslot != null && room != null;
  }

  // ------------------------------------------------------------ helpers for constraints

  /** The timeslot; only call on placed classes. */
  public Timeslot slot() {
    return Objects.requireNonNull(timeslot, () -> "Not placed: " + id);
  }

  /** The room; only call on placed classes. */
  public Room assignedRoom() {
    return Objects.requireNonNull(room, () -> "No room: " + id);
  }

  public DayOfWeek getDay() {
    return slot().day();
  }

  public int getStartHour() {
    return slot().startHour();
  }

  /** The first hour after the class (exclusive end). */
  public int getEndHour() {
    return slot().startHour() + spec.hours();
  }

  public Teacher getTeacher() {
    return spec.teacher();
  }

  public LessonType getType() {
    return spec.type();
  }

  public List<StudentGroup> getGroups() {
    return spec.groups();
  }

  public WeekSet getWeeks() {
    return spec.weeks();
  }

  public int getHours() {
    return spec.hours();
  }

  /** True when both classes share at least one subgroup. */
  public boolean sharesGroupWith(Lesson other) {
    List<StudentGroup> mine = spec.groups();
    return other.spec.groups().stream().anyMatch(mine::contains);
  }

  /** True when both are placed on the same day, at overlapping hours, in overlapping weeks. */
  public boolean clashesWith(Lesson other) {
    return getDay() == other.getDay()
        && getStartHour() < other.getEndHour()
        && other.getStartHour() < getEndHour()
        && getWeeks().overlaps(other.getWeeks());
  }

  @Override
  public String toString() {
    return spec.type().label() + " " + spec.subject() + " (" + spec.teacher().name() + ")";
  }
}
