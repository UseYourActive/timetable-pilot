package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.GroupInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.PreferenceInput;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/** Turns an exam session document into the exam solver's problem (ADR 0012). */
public final class ExamProblemBuilder {

  /**
   * Exam weekdays when the session names none: Monday to Saturday, as in the official schedules.
   */
  static final Set<DayOfWeek> DEFAULT_WEEKDAYS =
      EnumSet.range(DayOfWeek.MONDAY, DayOfWeek.SATURDAY);

  /** Start times when the session names none: those of the official schedules. */
  static final List<LocalTime> DEFAULT_STARTS =
      List.of(LocalTime.of(9, 0), LocalTime.of(11, 0), LocalTime.of(13, 0));

  /** Every exam ends by then (rule E1). */
  static final LocalTime DAY_END = LocalTime.of(20, 0);

  static final int DEFAULT_DURATION = 2;

  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd.MM.yyyy 'г.'");

  private ExamProblemBuilder() {}

  /**
   * The problem to plan.
   *
   * @param input the session document
   * @param rooms the room catalog
   * @param gaps the configured minimum gaps
   * @param weights the rule levels and weights
   * @throws IllegalArgumentException when it cannot be planned, such as an exam that no start time
   *     lets end by 20:00 (rule E1)
   */
  public static ExamSchedule build(
      ExamSessionInput input, List<Room> rooms, ExamGaps gaps, ExamConstraintWeights weights) {
    return build(input, rooms, gaps, weights, true);
  }

  /**
   * The problem to put stored placements back into. Exams that end after 20:00 are not refused, so
   * schedules stored before they were (#539) still open. Its rooms are the whole catalogue, so an
   * exam is found in its room after that was closed or corrected (#891); the candidates are those
   * of a new run.
   */
  static ExamSchedule buildToRead(
      ExamSessionInput input, List<Room> rooms, ExamGaps gaps, ExamConstraintWeights weights) {
    return build(input, rooms, gaps, weights, false);
  }

  private static ExamSchedule build(
      ExamSessionInput input,
      List<Room> rooms,
      ExamGaps gaps,
      ExamConstraintWeights weights,
      boolean toPlan) {
    ExamSessionInput.Session in = input.session();
    ExamSession session = session(in, gaps);
    List<ExamSlot> slots = slots(in, input.nonExamDays() == null ? List.of() : input.nonExamDays());
    requireAgreedSlots(input, slots, toPlan);
    if (slots.isEmpty()) {
      throw new IllegalArgumentException("The session has no exam day");
    }
    List<Room> usable = usable(Room.open(rooms));
    List<Room> known = toPlan ? usable : rooms;
    List<Exam> exams = new ArrayList<>();
    Set<String> ids = new HashSet<>();
    for (ExamInput exam : input.exams()) {
      if (!ids.add(exam.id())) {
        throw new IllegalArgumentException("Duplicate exam id " + exam.id());
      }
      exams.add(exam(exam, in.kind(), slots, usable, known, toPlan));
    }
    return new ExamSchedule(
        session, slots, known, exams, preferences(input.teacherPreferences()), weights.overrides());
  }

  /**
   * Refuses exams whose agreed slot (rule E10) does not exist, such as a date that was closed after
   * the import: the solver may not change an agreement.
   *
   * @param toPlan whether the exam must also end by 20:00, as in every new run
   * @throws IllegalArgumentException naming every such exam and what staff can do
   */
  private static void requireAgreedSlots(
      ExamSessionInput input, List<ExamSlot> slots, boolean toPlan) {
    List<String> errors = new ArrayList<>();
    for (ExamInput exam : input.exams()) {
      ExamSessionInput.FixedSlot fixed = exam.fixed();
      if (fixed == null) {
        continue;
      }
      List<ExamSlot> sameDay =
          slots.stream().filter(slot -> slot.date().equals(fixed.date())).toList();
      if (sameDay.isEmpty()) {
        errors.add(
            "Изпит %s: уговорената дата %s не е изпитен ден"
                .formatted(exam.id(), DAY.format(fixed.date())));
      } else if (sameDay.stream()
          .noneMatch(slot ->
              slot.start().equals(fixed.start())
                  && (!toPlan || slot.startMinute() <= latestStart(exam)))) {
        errors.add(
            "Изпит %s: уговореният час %s на %s не е начален час, от който изпитът завършва до %s"
                .formatted(exam.id(), fixed.start(), DAY.format(fixed.date()), DAY_END));
      }
    }
    if (!errors.isEmpty()) {
      throw new IllegalArgumentException(
          String.join("; ", errors)
              + ". Поправете уговорените дати и часове във файла на сесията и го импортирайте"
              + " отново.");
    }
  }

  private static int duration(ExamInput exam) {
    return exam.durationHours() == null ? DEFAULT_DURATION : exam.durationHours();
  }

  /** The last minute of the day at which the exam may start and still end by 20:00 (E1). */
  private static int latestStart(ExamInput exam) {
    // Minutes of the day, because LocalTime starts again at 00:00 after midnight.
    return DAY_END.toSecondOfDay() / 60 - Exam.minutes(duration(exam));
  }

  /**
   * Refuses names that lead nowhere: a fixed room that no exam can use or that is closed (rule E10)
   * and a regular exam that is not in the document (rule E16). Only the import asks for this;
   * {@link #build} stays lenient, so sessions stored before the check still open.
   *
   * @throws IllegalArgumentException naming every such exam, its field and the value
   */
  static void requireKnownNames(ExamSessionInput input, List<Room> rooms) {
    Map<String, Room> usable =
        usable(rooms).stream().collect(Collectors.toMap(Room::id, Function.identity()));
    Set<String> examIds = input.exams().stream().map(ExamInput::id).collect(Collectors.toSet());
    List<String> errors = new ArrayList<>();
    for (ExamInput exam : input.exams()) {
      String room = exam.fixed() == null ? null : exam.fixed().room();
      if (room != null) {
        Room fixed = usable.get(room);
        if (fixed == null) {
          errors.add("Изпит " + exam.id() + ": fixed.room „" + room + "“ не е зала за изпити");
        } else if (fixed.closed()) {
          errors.add("Изпит " + exam.id() + ": fixed.room „" + room + "“ е затворена");
        }
      }
      String regular = exam.resitOf();
      if (regular != null && regular.equals(exam.id())) {
        errors.add("Изпит " + exam.id() + ": resitOf „" + regular + "“ сочи самия изпит");
      } else if (regular != null && !examIds.contains(regular)) {
        errors.add("Изпит " + exam.id() + ": resitOf „" + regular + "“ не е изпит от сесията");
      }
    }
    if (!errors.isEmpty()) {
      throw new IllegalArgumentException(String.join("; ", errors));
    }
  }

  /** The rooms exams may take: those that hold one class at a time. */
  private static List<Room> usable(List<Room> rooms) {
    return rooms.stream().filter(room -> !room.isShared()).toList();
  }

  /** The wishes as problem facts, numbered in input order. */
  static List<TeacherPreference> preferences(@Nullable List<PreferenceInput> in) {
    if (in == null) {
      return List.of();
    }
    List<TeacherPreference> preferences = new ArrayList<>();
    for (PreferenceInput p : in) {
      preferences.add(
          new TeacherPreference(
              "preference-" + (preferences.size() + 1),
              p.teacher(),
              p.kind(),
              p.dates() == null ? Set.of() : Set.copyOf(p.dates()),
              p.weekdays() == null ? Set.of() : Set.copyOf(p.weekdays()),
              p.from(),
              p.to()));
    }
    return preferences;
  }

  static ExamSession session(ExamSessionInput.Session in, ExamGaps gaps) {
    Integer override = in.minDaysBetween();
    int resit =
        override != null && in.kind() == ExamKind.RESIT
            ? override
            : gaps.of(in.studyForm(), ExamKind.RESIT);
    int regular = override != null ? override : gaps.of(in.studyForm(), in.kind());
    return new ExamSession(in.kind(), in.studyForm(), in.firstDay(), in.lastDay(), regular, resit);
  }

  /** Every exam day of the session × start time, in order. */
  static List<ExamSlot> slots(ExamSessionInput.Session in, List<LocalDate> closed) {
    Set<DayOfWeek> weekdays =
        in.weekdays() == null || in.weekdays().isEmpty()
            ? DEFAULT_WEEKDAYS
            : EnumSet.copyOf(in.weekdays());
    List<LocalTime> starts =
        in.startTimes() == null || in.startTimes().isEmpty()
            ? DEFAULT_STARTS
            : in.startTimes().stream().sorted().toList();
    List<ExamSlot> slots = new ArrayList<>();
    int dayIndex = 0;
    for (LocalDate date = in.firstDay(); !date.isAfter(in.lastDay()); date = date.plusDays(1)) {
      if (!weekdays.contains(date.getDayOfWeek()) || closed.contains(date)) {
        continue;
      }
      for (LocalTime start : starts) {
        slots.add(new ExamSlot(date, start, dayIndex));
      }
      dayIndex++;
    }
    return slots;
  }

  private static Exam exam(
      ExamInput in,
      ExamKind sessionKind,
      List<ExamSlot> slots,
      List<Room> rooms,
      List<Room> known,
      boolean toPlan) {
    if (in.examiners().isEmpty()) {
      throw new IllegalArgumentException("Exam " + in.id() + " has no examiner");
    }
    int duration = duration(in);
    int latestStart = latestStart(in);
    List<ExamSlot> fitting =
        slots.stream().filter(slot -> slot.startMinute() <= latestStart).toList();
    if (fitting.isEmpty() && toPlan) {
      throw new IllegalArgumentException(
          "Изпит "
              + in.id()
              + ": "
              + duration
              + " ак. ч. не завършват до "
              + DAY_END
              + " от нито един начален час");
    }
    Set<String> allowed = in.rooms() == null ? Set.of() : Set.copyOf(in.rooms());
    List<StudentGroup> groups =
        in.groups() == null
            ? List.of()
            : in.groups().stream().map(ExamProblemBuilder::group).toList();
    Exam exam =
        new Exam(
            in.id(),
            in.discipline(),
            groups,
            in.examiners(),
            in.students(),
            duration,
            in.roomType(),
            allowed,
            in.sitting() == null ? in.id() : in.sitting(),
            in.kind() == null ? sessionKind : in.kind(),
            in.resitOf(),
            fitting,
            candidateRooms(rooms, in.roomType(), allowed, in.students()));
    ExamSessionInput.FixedSlot fixed = in.fixed();
    if (fixed != null) {
      ExamSlot slot =
          (toPlan ? fitting : slots)
              .stream()
                  .filter(s -> s.date().equals(fixed.date()) && s.start().equals(fixed.start()))
                  .findFirst()
                  .orElseThrow();
      Room room =
          fixed.room() == null
              ? null
              : known.stream().filter(r -> r.id().equals(fixed.room())).findFirst().orElse(null);
      exam.keepSlot(slot);
      exam.place(slot, room, room != null);
      if (room == null) {
        // Only the slot is agreed: keep it out of the slot moves by giving it that slot alone.
        exam =
            new Exam(
                exam.getId(),
                exam.getDiscipline(),
                exam.getGroups(),
                exam.getExaminers(),
                exam.getStudents(),
                exam.getDurationHours(),
                exam.getRoomType(),
                exam.getAllowedRooms(),
                exam.getSitting(),
                exam.getKind(),
                exam.getRegularId(),
                List.of(slot),
                exam.getCandidateRooms());
        exam.place(slot, null, false);
      }
    }
    return exam;
  }

  /**
   * Rooms of the right type and list that seat the students; when none seats them, every room of
   * the type, so the solver still places the exam and the capacity rule reports it.
   */
  static List<Room> candidateRooms(
      List<Room> rooms, @Nullable RoomType type, Set<String> allowed, int students) {
    List<Room> suitable =
        rooms.stream()
            .filter(room -> type == null || room.type() == type)
            .filter(room -> allowed.isEmpty() || allowed.contains(room.id()))
            .toList();
    if (suitable.isEmpty()) {
      suitable = rooms;
    }
    List<Room> seating = suitable.stream().filter(room -> room.capacity() >= students).toList();
    return seating.isEmpty() ? suitable : seating;
  }

  private static StudentGroup group(GroupInput in) {
    return new StudentGroup(
        in.specialty(),
        in.course(),
        Objects.requireNonNullElse(in.language(), "BULGARIAN"),
        in.group(),
        Objects.requireNonNullElse(in.subgroup(), ""));
  }
}
