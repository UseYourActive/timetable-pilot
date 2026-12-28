package bg.tuvarna.timetable.students.control;

import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.exams.control.ExamPlacements;
import bg.tuvarna.timetable.exams.control.ExamScheduleService;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.export.control.ExamCalendarFileStore;
import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.students.entity.StudentExams;
import bg.tuvarna.timetable.students.entity.StudentList;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Finds a student's own exams by faculty number in every published exam schedule (F8, F10, ticket
 * #493). Drafts and cancelled schedules are never read.
 *
 * <p>Full-time: an exam of the whole group or of the student's subgroup. Part-time (open question
 * E9, working value "one group per course"): every exam of the specialty and course, because the
 * whole course sits together. A resit without groups counts when its regular exam counts; a
 * full-time resit planned per teacher, without groups and regular exam, is left out.
 */
@ApplicationScoped
public class StudentExamLookup {

  private final StudentStore students;
  private final Schedules schedules;

  @Inject
  public StudentExamLookup(
      StudentStore students, ExamScheduleService schedules, ExamCalendarFileStore calendars) {
    this(
        students,
        new Schedules() {
          @Override
          public List<ExamRun> list() {
            return schedules.list(false);
          }

          @Override
          public Optional<ExamSchedule> schedule(UUID id) {
            return schedules.schedule(id);
          }

          @Override
          public List<ExamCalendarFile> calendars(UUID id) {
            return calendars.list(id);
          }
        });
  }

  StudentExamLookup(StudentStore students, Schedules schedules) {
    this.students = students;
    this.schedules = schedules;
  }

  /** The part of the exam runs a lookup reads; a seam for unit tests. */
  interface Schedules {
    /** Every run that is not cancelled. */
    List<ExamRun> list();

    Optional<ExamSchedule> schedule(UUID id);

    /** The stored calendars of a run. */
    List<ExamCalendarFile> calendars(UUID id);
  }

  /**
   * The student's exams of every published exam schedule, with the calendars of their groups.
   *
   * @return empty for an unknown or malformed number and for a number without a matching exam alike
   */
  public Optional<StudentExams> lookup(String facultyNumber) {
    String number = StudentList.normalize(facultyNumber);
    if (number == null) {
      return Optional.empty();
    }
    Optional<StudentGroup> found = students.group(number);
    if (found.isEmpty()) {
      return Optional.empty();
    }
    StudentGroup student = found.get();
    List<StudentExams.Found> exams = new ArrayList<>();
    List<ExamCalendarFile> calendars = new ArrayList<>();
    for (ExamRun run : schedules.list()) {
      if (!run.isPublic()) {
        continue;
      }
      Optional<ExamSchedule> schedule = schedules.schedule(run.id());
      if (schedule.isEmpty()) {
        continue;
      }
      ExamSession session = schedule.get().getSession();
      List<Exam> matched = matching(student, session, ExamPlacements.byTime(schedule.get()));
      if (matched.isEmpty()) {
        continue;
      }
      matched.forEach(
          exam -> exams.add(new StudentExams.Found(run.id(), session.studyForm(), exam)));
      Set<String> keys = calendarKeys(student, session, matched);
      schedules.calendars(run.id()).stream()
          .filter(file -> keys.contains(file.key()))
          .forEach(calendars::add);
    }
    if (exams.isEmpty()) {
      return Optional.empty();
    }
    return Optional.of(new StudentExams(student, byTime(exams), distinctKeys(calendars)));
  }

  /**
   * The exams of a session the student sits, in the given order.
   *
   * @param student the student's subgroup from the imported list
   * @param session the session the exams belong to
   * @param exams the exams of one schedule
   */
  static List<Exam> matching(StudentGroup student, ExamSession session, List<Exam> exams) {
    Map<String, Exam> byId =
        exams.stream().collect(Collectors.toMap(Exam::getId, Function.identity(), (a, b) -> a));
    return exams.stream().filter(exam -> sits(student, session, exam, byId)).toList();
  }

  private static boolean sits(
      StudentGroup student, ExamSession session, Exam exam, Map<String, Exam> byId) {
    if (exam.getGroups().isEmpty()) {
      String regularId = exam.getRegularId();
      Exam regular = regularId == null ? null : byId.get(regularId);
      return exam.getKind() == ExamKind.RESIT
          && regular != null
          && regular != exam
          && hasGroupOf(student, session, regular);
    }
    return hasGroupOf(student, session, exam);
  }

  private static boolean hasGroupOf(StudentGroup student, ExamSession session, Exam exam) {
    return exam.getGroups().stream().anyMatch(group -> isOf(student, session, group));
  }

  /** Whether an exam group of the session takes in the student. */
  static boolean isOf(StudentGroup student, ExamSession session, StudentGroup group) {
    if (session.studyForm() == StudyForm.PART_TIME) {
      String suffix = LessonAssembler.PART_TIME_SUFFIX;
      if (!student.specialty().endsWith(suffix)) {
        return false;
      }
      String base =
          student.specialty().substring(0, student.specialty().length() - suffix.length());
      return (group.specialty().equals(base) || group.specialty().equals(student.specialty()))
          && group.course() == student.course()
          && group.language().equals(student.language());
    }
    return group.cohortKey().equals(student.cohortKey())
        && (group.subgroup().isEmpty() || group.subgroup().equals(student.subgroup()));
  }

  /** The keys of the calendars of the exam groups that take in the student. */
  private static Set<String> calendarKeys(
      StudentGroup student, ExamSession session, List<Exam> matched) {
    Set<String> keys = new LinkedHashSet<>();
    for (Exam exam : matched) {
      for (StudentGroup group : exam.getGroups()) {
        if (isOf(student, session, group)) {
          keys.add(groupCalendarKey(session.kind(), session.studyForm(), group.toString()));
        }
      }
    }
    return keys;
  }

  /**
   * The key of a group's exam calendar, the same formula as {@code ExamCalendarExporter.key} of the
   * export service: {@code exam-group-} and the first 16 hex digits of the SHA-256 of {@code
   * <session kind>|<study form>|<group>}.
   */
  public static String groupCalendarKey(ExamKind kind, StudyForm studyForm, String owner) {
    String text = kind.name() + "|" + studyForm.name() + "|" + owner;
    try {
      byte[] hash =
          MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
      return ExamCalendarFile.GROUP_PREFIX + HexFormat.of().formatHex(hash).substring(0, 16);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** By date and start over all schedules, unplaced last; the order of each schedule otherwise. */
  static List<StudentExams.Found> byTime(List<StudentExams.Found> exams) {
    return exams.stream()
        .sorted(
            Comparator.comparing(
                (StudentExams.Found found) -> found.exam().getSlot(),
                Comparator.nullsLast(Comparator.naturalOrder())))
        .toList();
  }

  private static List<ExamCalendarFile> distinctKeys(List<ExamCalendarFile> files) {
    Set<String> seen = new LinkedHashSet<>();
    return files.stream().filter(file -> seen.add(file.key())).toList();
  }
}
