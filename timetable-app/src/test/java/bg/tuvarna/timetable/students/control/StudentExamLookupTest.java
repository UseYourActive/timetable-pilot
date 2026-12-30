package bg.tuvarna.timetable.students.control;

import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import bg.tuvarna.timetable.exams.control.ExamProposalMother;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamRun;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.students.entity.StudentExams;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/** The matching of a student's exams by faculty number (ticket #493), without a database. */
class StudentExamLookupTest {

  private static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);
  private static final OffsetDateTime T0 =
      OffsetDateTime.of(2027, 1, 1, 8, 0, 0, 0, ZoneOffset.UTC);
  private static final Room HALL = new Room("101 Е", RoomType.LECTURE_HALL, 100, true, true, null);

  static final StudentGroup S1A = new StudentGroup("СИТ", 2, "BULGARIAN", "1", "а");
  static final StudentGroup G1 = new StudentGroup("СИТ", 2, "BULGARIAN", "1", "");
  static final StudentGroup G1A = S1A;
  static final StudentGroup G1B = new StudentGroup("СИТ", 2, "BULGARIAN", "1", "б");
  static final StudentGroup G2 = new StudentGroup("СИТ", 2, "BULGARIAN", "2", "");
  static final StudentGroup G1_ENGLISH = new StudentGroup("СИТ", 2, "ENGLISH", "1", "");
  static final StudentGroup G1_COURSE3 = new StudentGroup("СИТ", 3, "BULGARIAN", "1", "");

  static final StudentGroup PART_TIME_STUDENT =
      new StudentGroup("СИТ (задочно)", 2, "BULGARIAN", "1", "");
  static final StudentGroup COURSE = new StudentGroup("СИТ", 2, "BULGARIAN", "з", "");
  static final StudentGroup COURSE_WITH_SUFFIX =
      new StudentGroup("СИТ (задочно)", 2, "BULGARIAN", "з", "");
  static final StudentGroup OTHER_COURSE = new StudentGroup("СИТ", 3, "BULGARIAN", "з", "");
  static final StudentGroup OTHER_LANGUAGE = new StudentGroup("СИТ", 2, "ENGLISH", "з", "");

  static final ExamSession FULL_TIME = session(ExamKind.REGULAR, StudyForm.FULL_TIME);
  static final ExamSession PART_TIME = session(ExamKind.REGULAR, StudyForm.PART_TIME);

  private final MemoryStudents students = new MemoryStudents();
  private final MemorySchedules schedules = new MemorySchedules();
  private final PublishedExams kept =
      new PublishedExams(schedules::schedule, new SimpleMeterRegistry());
  private final StudentExamLookup lookup = new StudentExamLookup(students, schedules, kept);

  // ------------------------------------------------------------------ matching

  @Test
  void a_full_time_subgroup_sits_the_whole_group_and_its_own_subgroup_only() {
    Exam whole = exam("whole", G1);
    Exam own = exam("own", G1A);
    Exam otherSubgroup = exam("other-subgroup", G1B);
    Exam otherGroup = exam("other-group", G2);
    Exam otherLanguage = exam("other-language", G1_ENGLISH);
    Exam otherCourse = exam("other-course", G1_COURSE3);
    Exam joint = exam("joint", G2, G1A);

    assertThat(
            StudentExamLookup.matching(
                S1A,
                FULL_TIME,
                List.of(whole, own, otherSubgroup, otherGroup, otherLanguage, otherCourse, joint)))
        .containsExactly(whole, own, joint);
  }

  @Test
  void a_subgroup_is_found_for_the_proposed_exam_of_its_whole_group_in_its_own_language() {
    List<StudentGroup> proposed = ExamProposalMother.groupsProposedFor(G1A, G1B);

    assertThat(proposed).containsExactly(G1);
    assertThat(StudentExamLookup.isOf(G1B, FULL_TIME, proposed.getFirst())).isTrue();
    assertThat(
            StudentExamLookup.isOf(
                new StudentGroup("СИТ", 2, "ENGLISH", "1", "б"), FULL_TIME, proposed.getFirst()))
        .isFalse();
  }

  @Test
  void a_part_time_student_sits_every_exam_of_the_course_with_or_without_the_suffix() {
    Exam plain = exam("plain", COURSE);
    Exam suffixed = exam("suffixed", COURSE_WITH_SUFFIX);
    Exam otherCourse = exam("other-course", OTHER_COURSE);
    Exam otherLanguage = exam("other-language", OTHER_LANGUAGE);
    Exam resit = resit("resit", "plain", COURSE);

    assertThat(
            StudentExamLookup.matching(
                PART_TIME_STUDENT,
                PART_TIME,
                List.of(plain, suffixed, otherCourse, otherLanguage, resit)))
        .containsExactly(plain, suffixed, resit);
  }

  @Test
  void a_full_time_student_sits_no_part_time_exam_and_the_other_way_round() {
    assertThat(StudentExamLookup.matching(S1A, PART_TIME, List.of(exam("course", COURSE))))
        .isEmpty();
    assertThat(
            StudentExamLookup.matching(
                PART_TIME_STUDENT,
                FULL_TIME,
                List.of(exam("full", new StudentGroup("СИТ", 2, "BULGARIAN", "1", "")))))
        .isEmpty();
  }

  @Test
  void a_resit_without_groups_counts_through_its_regular_exam_only() {
    Exam regular = exam("regular", G1);
    Exam linked = resit("linked", "regular");
    Exam perTeacher = resit("per-teacher", null);
    Exam otherRegular = exam("other-regular", G2);
    Exam linkedToOther = resit("linked-to-other", "other-regular");
    Exam linkedToMissing = resit("linked-to-missing", "missing");

    assertThat(
            StudentExamLookup.matching(
                S1A,
                session(ExamKind.RESIT, StudyForm.FULL_TIME),
                List.of(regular, linked, perTeacher, otherRegular, linkedToOther, linkedToMissing)))
        .containsExactly(regular, linked);
  }

  // ------------------------------------------------------------------ calendar key

  @Test
  void the_calendar_key_is_the_one_the_export_service_writes() {
    // The values of ExamCalendarKeyTest in timetable-export, computed by ExamCalendarExporter.key.
    assertThat(
            StudentExamLookup.groupCalendarKey(ExamKind.REGULAR, StudyForm.FULL_TIME, "СИТ 2к. 1а"))
        .isEqualTo("exam-group-bcb5fab034435159");
    assertThat(
            StudentExamLookup.groupCalendarKey(ExamKind.RESIT, StudyForm.FULL_TIME, "СИТ 2к. 1а"))
        .isEqualTo("exam-group-e7a4585d49748bb3");
  }

  // ------------------------------------------------------------------ lookup

  @Test
  void only_published_runs_are_read() {
    students.groups.put("12345", S1A);
    UUID published = schedules.add(run(published()), FULL_TIME, exam("p", G1));
    schedules.add(run(PublicationState.draft()), FULL_TIME, exam("d", G1));
    schedules.add(run(published().cancel("staff", T0.plusDays(1))), FULL_TIME, exam("c", G1));
    schedules.add(run(null), FULL_TIME, exam("s", G1));
    schedules.add(run(RunStatus.FAILED, null), FULL_TIME, exam("f", G1));

    StudentExams found = lookup.lookup("12345").orElseThrow();

    assertThat(found.group()).isEqualTo(S1A);
    assertThat(found.exams())
        .extracting(f -> f.exam().getId(), StudentExams.Found::examScheduleId)
        .containsExactly(org.assertj.core.groups.Tuple.tuple("p", published));
    assertThat(schedules.read).containsExactly(published);
  }

  @Test
  void twelve_schedules_are_built_once_for_every_student() {
    students.groups.put("12345", S1A);
    students.groups.put("67890", G2);
    List<UUID> all = new ArrayList<>();
    for (int i = 0; i < 12; i++) {
      all.add(schedules.add(run(published()), FULL_TIME, exam("one", G1), exam("two", G2)));
    }

    assertThat(lookup.lookup("12345").orElseThrow().exams()).hasSize(12);
    assertThat(schedules.read).containsExactlyElementsOf(all);

    assertThat(lookup.lookup("12345").orElseThrow().exams()).hasSize(12);
    assertThat(lookup.lookup("67890").orElseThrow().exams())
        .hasSize(12)
        .allMatch(found -> found.exam().getId().equals("two"));
    assertThat(schedules.read).hasSize(12);
  }

  @Test
  void a_schedule_that_is_cancelled_is_left_out_and_forgotten() {
    students.groups.put("12345", S1A);
    UUID stays = schedules.add(run(published()), FULL_TIME, exam("stays", G1));
    ExamRun goes = run(published());
    schedules.add(goes, FULL_TIME, exam("goes", G1));
    assertThat(lookup.lookup("12345").orElseThrow().exams()).hasSize(2);
    assertThat(kept.entries()).isEqualTo(2);

    schedules.runs.remove(goes); // list(false) leaves cancelled runs out

    assertThat(lookup.lookup("12345").orElseThrow().exams())
        .extracting(StudentExams.Found::examScheduleId)
        .containsExactly(stays);
    assertThat(kept.entries()).isEqualTo(1);
  }

  @Test
  void a_published_run_without_a_session_document_is_left_out() {
    students.groups.put("12345", S1A);
    schedules.runs.add(run(published()));
    UUID complete = schedules.add(run(published()), FULL_TIME, exam("a", G1));

    assertThat(lookup.lookup("12345").orElseThrow().exams())
        .extracting(StudentExams.Found::examScheduleId)
        .containsExactly(complete);
  }

  @Test
  void a_calendar_stored_after_the_first_lookup_is_in_the_next_answer() {
    students.groups.put("12345", S1A);
    UUID id = schedules.add(run(published()), FULL_TIME, exam("a", G1));
    assertThat(lookup.lookup("12345").orElseThrow().calendars()).isEmpty();
    String key =
        StudentExamLookup.groupCalendarKey(ExamKind.REGULAR, StudyForm.FULL_TIME, G1.toString());

    schedules.calendars.put(id, List.of(file(id, key, G1.toString())));

    assertThat(lookup.lookup("12345").orElseThrow().calendars())
        .extracting(ExamCalendarFile::key)
        .containsExactly(key);
    assertThat(schedules.read).containsExactly(id);
  }

  @Test
  void exams_of_all_schedules_are_ordered_by_date_and_start_with_unplaced_last() {
    students.groups.put("12345", S1A);
    UUID first =
        schedules.add(
            run(published()),
            FULL_TIME,
            exam("late", G1).place(slot(5, 9), HALL, false),
            exam("unplaced", G1).place(null, null, false),
            exam("early", G1).place(slot(1, 13), HALL, false));
    UUID second =
        schedules.add(
            run(published()), PART_TIME, exam("other-form", COURSE).place(slot(1, 9), HALL, false));
    UUID third =
        schedules.add(
            run(published()),
            FULL_TIME,
            exam("same-day-earlier", G1A).place(slot(1, 9), HALL, false));

    StudentExams found = lookup.lookup("12345").orElseThrow();

    assertThat(found.exams())
        .extracting(
            f -> f.exam().getId(),
            StudentExams.Found::examScheduleId,
            StudentExams.Found::studyForm)
        .containsExactly(
            org.assertj.core.groups.Tuple.tuple("same-day-earlier", third, StudyForm.FULL_TIME),
            org.assertj.core.groups.Tuple.tuple("early", first, StudyForm.FULL_TIME),
            org.assertj.core.groups.Tuple.tuple("late", first, StudyForm.FULL_TIME),
            org.assertj.core.groups.Tuple.tuple("unplaced", first, StudyForm.FULL_TIME));
    assertThat(second).isNotNull();
  }

  @Test
  void the_calendars_are_those_of_the_student_s_exam_groups_each_once() {
    students.groups.put("12345", S1A);
    UUID id =
        schedules.add(
            run(published()), FULL_TIME, exam("a", G1), exam("b", G1, G2), exam("c", G1A));
    String whole =
        StudentExamLookup.groupCalendarKey(ExamKind.REGULAR, StudyForm.FULL_TIME, G1.toString());
    String own =
        StudentExamLookup.groupCalendarKey(ExamKind.REGULAR, StudyForm.FULL_TIME, G1A.toString());
    String other =
        StudentExamLookup.groupCalendarKey(ExamKind.REGULAR, StudyForm.FULL_TIME, G2.toString());
    schedules.calendars.put(
        id,
        List.of(
            file(id, whole, G1.toString()),
            file(id, own, G1A.toString()),
            file(id, other, G2.toString()),
            file(id, "exam-teacher-0123456789abcdef", "T1")));
    UUID again = schedules.add(run(published()), FULL_TIME, exam("d", G1));
    schedules.calendars.put(again, List.of(file(again, whole, G1.toString())));

    StudentExams found = lookup.lookup("12345").orElseThrow();

    assertThat(found.calendars()).extracting(ExamCalendarFile::key).containsExactly(whole, own);
  }

  @Test
  void the_calendars_are_empty_when_none_is_stored() {
    students.groups.put("12345", S1A);
    schedules.add(run(published()), FULL_TIME, exam("a", G1));

    assertThat(lookup.lookup("12345").orElseThrow().calendars()).isEmpty();
  }

  @Test
  void unknown_malformed_and_unmatched_numbers_find_nothing() {
    students.groups.put("12345", G2);
    schedules.add(run(published()), FULL_TIME, exam("a", G1));

    assertThat(lookup.lookup("99999")).isEmpty();
    assertThat(lookup.lookup("abc!")).isEmpty();
    assertThat(lookup.lookup("12345")).isEmpty();
  }

  // ------------------------------------------------------------------ fixtures

  private static ExamSession session(ExamKind kind, StudyForm form) {
    return new ExamSession(kind, form, MONDAY, MONDAY.plusDays(20), 3, 2);
  }

  private static ExamSlot slot(int day, int hour) {
    return new ExamSlot(MONDAY.plusDays(day), LocalTime.of(hour, 0), day);
  }

  private static Exam exam(String id, StudentGroup... groups) {
    return build(id, List.of(groups), ExamKind.REGULAR, null);
  }

  private static Exam resit(String id, @Nullable String regularId, StudentGroup... groups) {
    return build(id, List.of(groups), ExamKind.RESIT, regularId);
  }

  private static Exam build(
      String id, List<StudentGroup> groups, ExamKind kind, @Nullable String regularId) {
    ExamSlot slot = slot(0, 9);
    return new Exam(
            id,
            "Дисциплина " + id,
            groups,
            List.of("T1"),
            30,
            2,
            RoomType.LECTURE_HALL,
            Set.of(),
            id,
            kind,
            regularId,
            List.of(slot),
            List.of(HALL))
        .place(slot, HALL, false);
  }

  private static PublicationState published() {
    return PublicationState.draft().publish("staff", T0);
  }

  private static ExamRun run(@Nullable PublicationState publication) {
    return run(publication == null ? RunStatus.SOLVING : RunStatus.SOLVED, publication);
  }

  private static ExamRun run(RunStatus status, @Nullable PublicationState publication) {
    return new ExamRun(
        UUID.randomUUID(),
        UUID.randomUUID(),
        status,
        T0,
        T0,
        10,
        1,
        0,
        "0hard/0soft",
        null,
        publication,
        0);
  }

  private static ExamCalendarFile file(UUID id, String key, String name) {
    return new ExamCalendarFile(id, key, name, "BEGIN:VCALENDAR", T0);
  }

  private static final class MemoryStudents extends StudentStore {
    final Map<String, StudentGroup> groups = new HashMap<>();

    MemoryStudents() {
      super(null, null);
    }

    @Override
    public Optional<StudentGroup> group(String facultyNumber) {
      return Optional.ofNullable(groups.get(facultyNumber));
    }
  }

  private static final class MemorySchedules implements StudentExamLookup.Schedules {
    final List<ExamRun> runs = new ArrayList<>();
    final Map<UUID, ExamSchedule> schedules = new HashMap<>();
    final Map<UUID, List<ExamCalendarFile>> calendars = new HashMap<>();
    final List<UUID> read = new ArrayList<>();

    UUID add(ExamRun run, ExamSession session, Exam... exams) {
      runs.add(run);
      schedules.put(
          run.id(),
          new ExamSchedule(
              session, List.of(), List.of(HALL), List.of(exams), ConstraintWeightOverrides.none()));
      return run.id();
    }

    @Override
    public List<ExamRun> list() {
      return runs;
    }

    /** The build function of the kept schedules; notes the runs it was asked for. */
    Optional<ExamSchedule> schedule(UUID id) {
      read.add(id);
      return Optional.ofNullable(schedules.get(id));
    }

    @Override
    public List<ExamCalendarFile> calendars(UUID id) {
      return calendars.getOrDefault(id, List.of());
    }
  }
}
