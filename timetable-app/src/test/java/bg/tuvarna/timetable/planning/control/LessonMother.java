package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

/** Builds lessons for tests: defaults for everything, override what the test is about. */
public final class LessonMother {

  public static final StudentGroup A = group("1", "а");
  public static final StudentGroup B = group("1", "б");
  public static final StudentGroup OTHER = group("2", "а");

  public static final Teacher T1 = new Teacher("t1", "ДОЦ ПЪРВИ ПРЕПОДАВАТЕЛ", "СИТ", List.of());
  public static final Teacher T2 = new Teacher("t2", "ГЛ АС ВТОРИ ПРЕПОДАВАТЕЛ", "СИТ", List.of());

  public static final Room HALL = new Room("608 Е", RoomType.LECTURE_HALL, 150, true, true, null);
  public static final Room HALL_2 =
      new Room("212 Е", RoomType.LECTURE_HALL, 120, true, false, null);
  public static final Room LAB = new Room("408 ТВ", RoomType.COMPUTER_LAB, 30, true, true, "СИТ");
  public static final Room SEMINAR =
      new Room("105 ТВ", RoomType.SEMINAR_ROOM, 60, false, false, "СИТ");
  public static final Room GYM =
      new Room("Спортна зала", RoomType.SPORTS_HALL, 300, false, false, null);

  private static final AtomicInteger IDS = new AtomicInteger();

  private String id = "";
  private String subject = "Тест";
  private Teacher teacher = T1;
  private LessonType type = LessonType.LECTURE;
  private List<StudentGroup> groups = List.of(A);
  private int hours = 2;
  private WeekSet weeks = WeekSet.fullTerm();
  private int lastTermWeek = WeekSet.TERM_WEEKS;
  private Map<StudentGroup, Integer> shorterTerms = Map.of();
  private int studentCount = 15;
  private RoomType requiredRoomType = null;
  private Set<String> allowedRooms = Set.of();
  private boolean projector;
  private boolean pc;
  private Timeslot timeslot = new Timeslot(DayOfWeek.MONDAY, 1);
  private Room room = HALL;
  private String academicYear = "2026/2027";
  private String semester = "ЗИМЕН";

  private LessonMother() {}

  public static LessonMother lesson() {
    return new LessonMother();
  }

  public static StudentGroup group(String group, String subgroup) {
    return new StudentGroup("Софтуерни и интернет технологии", 1, "BULGARIAN", group, subgroup);
  }

  public static Teacher blockedTeacher(BlockedTime... blocked) {
    return new Teacher("busy", "ЗАЕТ ПРЕПОДАВАТЕЛ", "СИТ", List.of(blocked));
  }

  /** The id of another class, as a corrected import gives it; a new one by default. */
  public LessonMother id(String value) {
    id = value;
    return this;
  }

  public LessonMother subject(String value) {
    subject = value;
    return this;
  }

  public LessonMother teacher(Teacher value) {
    teacher = value;
    return this;
  }

  public LessonMother type(LessonType value) {
    type = value;
    return this;
  }

  public LessonMother groups(StudentGroup... value) {
    groups = List.of(value);
    return this;
  }

  public LessonMother hours(int value) {
    hours = value;
    return this;
  }

  public LessonMother weeks(WeekSet value) {
    weeks = value;
    return this;
  }

  public LessonMother lastTermWeek(int value) {
    lastTermWeek = value;
    return this;
  }

  /** Groups whose term ends before that of the class, with their last week. */
  public LessonMother shorterTerms(Map<StudentGroup, Integer> value) {
    shorterTerms = value;
    return this;
  }

  public LessonMother students(int value) {
    studentCount = value;
    return this;
  }

  public LessonMother requires(RoomType value) {
    requiredRoomType = value;
    return this;
  }

  public LessonMother allowedRooms(String... ids) {
    allowedRooms = Set.of(ids);
    return this;
  }

  public LessonMother projector(boolean value) {
    projector = value;
    return this;
  }

  public LessonMother pc(boolean value) {
    pc = value;
    return this;
  }

  public LessonMother at(DayOfWeek day, int startHour) {
    timeslot = new Timeslot(day, startHour);
    return this;
  }

  /** A part-time class on a calendar date (R9). */
  public LessonMother on(LocalDate date, int startHour) {
    timeslot = Timeslot.on(date, startHour);
    return this;
  }

  public LessonMother academicYear(String value) {
    academicYear = value;
    return this;
  }

  public LessonMother semester(String value) {
    semester = value;
    return this;
  }

  public LessonMother in(Room value) {
    room = value;
    return this;
  }

  public LessonSpec spec() {
    return new LessonSpec(
        id.isEmpty() ? "L" + IDS.incrementAndGet() : id,
        subject,
        teacher,
        type,
        groups,
        hours,
        weeks,
        lastTermWeek,
        shorterTerms,
        studentCount,
        requiredRoomType,
        allowedRooms,
        projector,
        pc,
        "",
        semester,
        academicYear);
  }

  /** A placed lesson. */
  public Lesson build() {
    return new Lesson(spec(), List.of(room), timeslot, room);
  }
}
