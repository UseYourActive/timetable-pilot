package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/** Exams for rule tests. 2027-01-11 is a Monday. */
final class ExamMother {
  private ExamMother() {}

  static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);
  static final StudentGroup G1 = new StudentGroup("СИТ", 2, "BULGARIAN", "1", "");
  static final StudentGroup G1A = new StudentGroup("СИТ", 2, "BULGARIAN", "1", "а");
  static final StudentGroup G1B = new StudentGroup("СИТ", 2, "BULGARIAN", "1", "б");
  static final StudentGroup G2 = new StudentGroup("СИТ", 2, "BULGARIAN", "2", "");
  static final Room HALL = new Room("101 Е", RoomType.LECTURE_HALL, 100, true, true, null);
  static final Room HALL_2 = new Room("102 Е", RoomType.LECTURE_HALL, 100, true, true, null);
  static final Room LAB = new Room("608 Е", RoomType.COMPUTER_LAB, 30, true, true, null);

  static ExamSession fullTime(int regularGap, int resitGap) {
    return new ExamSession(
        ExamKind.REGULAR, StudyForm.FULL_TIME, MONDAY, MONDAY.plusDays(20), regularGap, resitGap);
  }

  static ExamSlot slot(int day, int hour) {
    return new ExamSlot(MONDAY.plusDays(day), LocalTime.of(hour, 0), day);
  }

  /** A wish of the teacher on the given weekdays (none: every day) between the hours. */
  static TeacherPreference wish(
      String teacher,
      PreferenceKind kind,
      Set<DayOfWeek> weekdays,
      @Nullable LocalTime from,
      @Nullable LocalTime to) {
    return new TeacherPreference(
        teacher + "-" + kind + "-" + weekdays + from + to,
        teacher,
        kind,
        Set.of(),
        weekdays,
        from,
        to);
  }

  /** A lecture on that day in the room; its teacher is these examiners. */
  static WeeklyClass weekly(
      int day, LocalTime start, LocalTime end, Room room, String... examiners) {
    return new WeeklyClass(
        "L-" + day + start + room.id(),
        MONDAY.plusDays(day),
        start,
        end,
        room.id(),
        "Бази данни",
        LessonType.LECTURE,
        "РОСЕН РАДКОВ",
        List.of(examiners));
  }

  static Builder exam(String id) {
    return new Builder(id);
  }

  static final class Builder {
    private final String id;
    private List<StudentGroup> groups = List.of(G1);
    private List<String> examiners = List.of("T1");
    private int students = 30;
    private int hours = 2;
    private @Nullable RoomType type = RoomType.LECTURE_HALL;
    private Set<String> allowed = Set.of();
    private @Nullable String sitting;
    private ExamKind kind = ExamKind.REGULAR;
    private @Nullable String regularId;
    private ExamSlot slot = slot(0, 9);
    private @Nullable Room room = HALL;
    private List<ExamSlot> others = List.of();
    private boolean pinned;

    private Builder(String id) {
      this.id = id;
    }

    Builder groups(StudentGroup... groups) {
      this.groups = List.of(groups);
      return this;
    }

    Builder examiners(String... examiners) {
      this.examiners = List.of(examiners);
      return this;
    }

    Builder students(int students) {
      this.students = students;
      return this;
    }

    Builder hours(int hours) {
      this.hours = hours;
      return this;
    }

    Builder type(@Nullable RoomType type) {
      this.type = type;
      return this;
    }

    Builder allowed(String... rooms) {
      this.allowed = Set.of(rooms);
      return this;
    }

    Builder sitting(String sitting) {
      this.sitting = sitting;
      return this;
    }

    Builder resitOf(String regularId) {
      this.kind = ExamKind.RESIT;
      this.regularId = regularId;
      return this;
    }

    Builder resit() {
      this.kind = ExamKind.RESIT;
      return this;
    }

    Builder at(int day, int hour) {
      this.slot = slot(day, hour);
      return this;
    }

    /** More slots the exam may take, besides its own. */
    Builder alternatives(ExamSlot... slots) {
      this.others = List.of(slots);
      return this;
    }

    Builder pinned() {
      this.pinned = true;
      return this;
    }

    Builder in(@Nullable Room room) {
      this.room = room;
      return this;
    }

    Exam build() {
      List<Room> rooms = new ArrayList<>(List.of(HALL, HALL_2, LAB));
      List<ExamSlot> candidates = new ArrayList<>(List.of(slot));
      candidates.addAll(others);
      return new Exam(
              id,
              "Дисциплина " + id,
              groups,
              examiners,
              students,
              hours,
              type,
              allowed,
              sitting == null ? id : sitting,
              kind,
              regularId,
              candidates,
              rooms)
          .place(slot, room, pinned);
    }
  }
}
