package bg.tuvarna.timetable.planning.entity;

import ai.timefold.solver.core.api.domain.entity.PlanningEntity;
import ai.timefold.solver.core.api.domain.entity.PlanningPin;
import ai.timefold.solver.core.api.domain.lookup.PlanningId;
import ai.timefold.solver.core.api.domain.valuerange.ValueRangeProvider;
import ai.timefold.solver.core.api.domain.variable.PlanningVariable;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import java.util.stream.Stream;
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

  /**
   * The first teaching day of the full-time term, for a part-time class (R9): its dates before the
   * term, or in weeks a weekly class does not run, never meet that class. Null when unknown.
   */
  private @Nullable LocalDate termStart;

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

  /**
   * A new, unplaced class with its own start times, such as the dates of a part-time class (R9).
   *
   * @param spec the fixed facts
   * @param candidateRooms the rooms the solver may choose from
   * @param candidateTimeslots the timeslots the solver may choose from
   */
  public Lesson(LessonSpec spec, List<Room> candidateRooms, List<Timeslot> candidateTimeslots) {
    this(spec, candidateRooms);
    this.candidateTimeslots = List.copyOf(candidateTimeslots);
  }

  /** A placed class. */
  public Lesson(LessonSpec spec, List<Room> candidateRooms, Timeslot timeslot, Room room) {
    this(spec, candidateRooms);
    this.timeslot = timeslot;
    this.room = room;
  }

  public @Nullable LocalDate getTermStart() {
    return termStart;
  }

  public void setTermStart(@Nullable LocalDate termStart) {
    this.termStart = termStart;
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

  /**
   * Makes the room of an already stored timetable a candidate when it is none, such as one that was
   * closed or got fewer seats since (#891): the solver's scoring accepts a placed class only on a
   * candidate.
   */
  public void keepRoom(Room stored) {
    if (!candidateRooms.contains(stored)) {
      candidateRooms = Stream.concat(candidateRooms.stream(), Stream.of(stored)).toList();
    }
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

  /** The weekday, or the date of a part-time class: the day the per-day rules count in. */
  public CalendarDay getCalendarDay() {
    return CalendarDay.of(slot());
  }

  /** True for a part-time class, placed on a calendar date (R9). */
  public boolean isDated() {
    return slot().isDated();
  }

  /**
   * True when both placed classes can meet in the same week on their day: two weekly classes in
   * overlapping weeks, two part-time classes on the same date, or a part-time class and a weekly
   * one on the same weekday when the date falls in a term week of the weekly class. Without a known
   * term start a part-time class meets the weekly classes of its weekday on every date.
   */
  public boolean meets(Lesson other) {
    Timeslot mine = slot();
    Timeslot theirs = other.slot();
    if (!mine.sameCalendarDay(theirs)) {
      return false;
    }
    if (mine.isDated() && theirs.isDated()) {
      return true;
    }
    if (mine.isDated()) {
      return inTermWeekOf(Objects.requireNonNull(mine.date()), termStart, other);
    }
    if (theirs.isDated()) {
      return inTermWeekOf(Objects.requireNonNull(theirs.date()), other.termStart, this);
    }
    return getWeeks().overlaps(other.getWeeks());
  }

  /**
   * True when the class can meet the weekly commitments of the term: a weekly class, or a part-time
   * date on or after the term start (or with no known term start).
   */
  public boolean inTerm() {
    LocalDate date = slot().date();
    return date == null || termStart == null || TermCalendar.week(termStart, date) >= 1;
  }

  private static boolean inTermWeekOf(
      LocalDate date, @Nullable LocalDate termStart, Lesson weekly) {
    if (termStart == null) {
      return true;
    }
    int week = TermCalendar.week(termStart, date);
    return week >= 1 && weekly.getWeeks().contains(week);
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
    return getStartHour() < other.getEndHour()
        && other.getStartHour() < getEndHour()
        && meets(other);
  }

  @Override
  public String toString() {
    return spec.type().label() + " " + spec.subject() + " (" + spec.teacher().name() + ")";
  }
}
