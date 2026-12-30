package bg.tuvarna.timetable.students.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.export.control.SheetBuilder;
import bg.tuvarna.timetable.export.entity.CancelledDates;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.RunStatus;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.students.entity.Student;
import bg.tuvarna.timetable.students.entity.StudentSheets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/** Import of the faculty numbers and the lookup of a student's timetable, without a database. */
class StudentTimetablesTest {

  private static final OffsetDateTime T0 =
      OffsetDateTime.of(2026, 9, 1, 8, 0, 0, 0, ZoneOffset.UTC);
  private static final UUID DATASET = UUID.randomUUID();
  private static final String HEADER = "faculty_number;specialty;course;language;group\n";

  private final Lesson lecture =
      lesson().subject("Компютърни мрежи").teacher(T1).groups(A, B).in(HALL).at(MONDAY, 1).build();
  private final Lesson labA =
      lesson()
          .subject("Компютърни мрежи")
          .type(LessonType.LAB)
          .teacher(T2)
          .groups(A)
          .in(LAB)
          .at(MONDAY, 3)
          .build();
  private final Lesson labB =
      lesson()
          .subject("Компютърни мрежи")
          .type(LessonType.LAB)
          .teacher(T2)
          .groups(B)
          .in(LAB)
          .at(MONDAY, 5)
          .build();
  private final Lesson otherLesson =
      lesson().subject("Бази от данни").teacher(T2).groups(OTHER).in(LAB).at(MONDAY, 9).build();

  private final MemoryStudents store = new MemoryStudents();
  private final MemoryRuns runs = new MemoryRuns();
  private final StudentTimetables service = new StudentTimetables(store, new OneDataset(), runs);

  @Test
  void an_import_stores_numbers_of_full_time_and_part_time_subgroups() {
    String csv =
        HEADER + "61362001;" + A.specialty() + ";1;;1а\n61362002;" + A.specialty() + ";1;;2а\n";

    Optional<List<Student>> stored = service.importList(DATASET, csv);

    assertThat(stored).isPresent();
    assertThat(stored.get())
        .extracting(Student::facultyNumber)
        .containsExactly("61362001", "61362002");
    assertThat(store.groups).containsEntry("61362001", A).containsEntry("61362002", OTHER);
  }

  @Test
  void an_unknown_dataset_stores_nothing() {
    assertThat(service.importList(UUID.randomUUID(), HEADER)).isEmpty();
    assertThat(store.replaced).isFalse();
  }

  @Test
  void a_wrong_line_stores_nothing() {
    String csv = HEADER + "61362001;" + A.specialty() + ";1;;9а\n";
    assertThatThrownBy(() -> service.importList(DATASET, csv))
        .isInstanceOf(IllegalArgumentException.class);
    assertThat(store.replaced).isFalse();
  }

  @Test
  void the_groups_of_a_dataset_are_those_of_both_forms() {
    assertThat(StudentTimetables.groups(dataset())).containsExactly(A, B, OTHER);
  }

  @Test
  void a_student_sees_the_sheet_of_the_own_subgroup_only() {
    store.groups.put("61362002", B);
    TimetableRun run = published(T0, T0, solved(lecture, labA, labB, otherLesson));

    StudentSheets found = service.lookup(" 61362002 ").orElseThrow();

    assertThat(found.timetableId()).isEqualTo(run.id());
    assertThat(found.subgroup()).isEqualTo("б");
    assertThat(found.sheets()).hasSize(1);
    Sheet sheet = found.sheets().getFirst();
    assertThat(sheet.subgroups()).containsExactly("б");
    assertThat(sheet.entries())
        .extracting(SheetEntry::lessonId)
        .containsExactlyInAnyOrder(lecture.getId(), labB.getId());
  }

  @Test
  void a_student_sees_the_dates_on_which_an_own_class_is_not_held() {
    store.groups.put("61362002", B);
    published(T0, T0, solved(lecture, labA, labB));
    LocalDate date = LocalDate.of(2026, 9, 28);
    runs.cancelled = new CancelledDates(Map.of(labB.getId(), Map.of(3, date)));

    Sheet sheet = service.lookup("61362002").orElseThrow().sheets().getFirst();

    assertThat(sheet.entries())
        .extracting(SheetEntry::lessonId, SheetEntry::cancelledDates)
        .containsExactlyInAnyOrder(
            tuple(lecture.getId(), List.of()), tuple(labB.getId(), List.of(date)));
  }

  @Test
  void a_malformed_or_unknown_number_finds_nothing() {
    store.groups.put("61362002", B);
    published(T0, T0, solved(lecture, labB));

    assertThat(service.lookup("6136-2002")).isEmpty();
    assertThat(service.lookup("99999999")).isEmpty();
  }

  @Test
  void drafts_and_runs_without_publication_are_never_used() {
    store.groups.put("61362002", B);
    runs.add(
        run(T0.plusDays(2), new PublicationState(Publication.DRAFT, null, null, null, null)),
        solved(lecture, labB));
    runs.add(run(T0.plusDays(3), null), solved(lecture, labB));

    assertThat(service.lookup("61362002")).isEmpty();
  }

  @Test
  void the_newest_publication_wins_whatever_the_age_of_the_run() {
    store.groups.put("61362002", B);
    published(T0.plusDays(5), T0, solved(lecture, labB));
    TimetableRun newest = published(T0, T0.plusDays(6), solved(labB));

    assertThat(service.lookup("61362002").orElseThrow().timetableId()).isEqualTo(newest.id());
  }

  @Test
  void a_newer_publication_without_the_group_or_a_solution_is_passed_over() {
    store.groups.put("61362002", B);
    TimetableRun older = published(T0, T0, solved(lecture, labB));
    published(T0, T0.plusDays(1), solved(otherLesson));
    runs.add(
        run(T0, new PublicationState(Publication.PUBLISHED, T0.plusDays(2), "x", null, null)),
        null);

    assertThat(service.lookup("61362002").orElseThrow().timetableId()).isEqualTo(older.id());
  }

  @Test
  void a_week_without_a_class_of_the_subgroup_is_left_out() {
    store.groups.put("61362001", A);
    store.groups.put("61362002", B);
    LocalDate monday = LocalDate.of(2026, 8, 31);
    Lesson both = lesson().teacher(T1).groups(A, B).in(HALL).hours(3).on(monday, 2).build();
    Lesson onlyA =
        lesson().teacher(T2).groups(A).in(LAB).hours(3).on(monday.plusWeeks(1), 2).build();
    Lesson onlyB =
        lesson().teacher(T2).groups(B).in(LAB).hours(3).on(monday.plusWeeks(2), 2).build();
    published(T0, T0, solved(both, onlyA, onlyB));

    assertThat(service.lookup("61362001").orElseThrow().sheets())
        .extracting(Sheet::key)
        .containsExactly(A.cohortKey() + "/1", A.cohortKey() + "/2");
    assertThat(service.lookup("61362002").orElseThrow().sheets())
        .extracting(Sheet::key)
        .containsExactly(B.cohortKey() + "/1", B.cohortKey() + "/3");
  }

  @Test
  void a_subgroup_without_any_class_is_answered_like_a_group_without_sheets() {
    store.groups.put("61362002", B);
    store.groups.put("61362003", OTHER);
    Lesson unplacedB = new Lesson(lesson().groups(B).spec(), List.of(LAB));
    published(T0, T0, solved(labA, unplacedB));

    assertThat(service.lookup("61362002")).isEqualTo(service.lookup("61362003")).isEmpty();

    TimetableRun older = published(T0, T0.minusDays(1), solved(lecture, labB));
    assertThat(service.lookup("61362002").orElseThrow().timetableId()).isEqualTo(older.id());
  }

  @Test
  void a_sheet_matches_every_part_of_the_subgroup() {
    Sheet sheet = SheetBuilder.build(solved(lecture, labA, labB), List.of(), List.of()).getFirst();

    assertThat(StudentTimetables.matches(sheet, A)).isTrue();
    assertThat(StudentTimetables.matches(sheet, B)).isTrue();
    assertThat(
            StudentTimetables.matches(sheet, new StudentGroup("Друга", 1, "BULGARIAN", "1", "а")))
        .isFalse();
    assertThat(
            StudentTimetables.matches(
                sheet, new StudentGroup(A.specialty(), 2, "BULGARIAN", "1", "а")))
        .isFalse();
    assertThat(
            StudentTimetables.matches(
                sheet, new StudentGroup(A.specialty(), 1, "ENGLISH", "1", "а")))
        .isFalse();
    assertThat(
            StudentTimetables.matches(
                sheet, new StudentGroup(A.specialty(), 1, "BULGARIAN", "2", "а")))
        .isFalse();
    assertThat(
            StudentTimetables.matches(
                sheet, new StudentGroup(A.specialty(), 1, "BULGARIAN", "1", "в")))
        .isFalse();
  }

  private TimetableRun published(
      OffsetDateTime createdAt, OffsetDateTime publishedAt, @Nullable Timetable solution) {
    TimetableRun run =
        run(createdAt, new PublicationState(Publication.PUBLISHED, publishedAt, "x", null, null));
    runs.add(run, solution);
    return run;
  }

  private static TimetableRun run(OffsetDateTime createdAt, @Nullable PublicationState state) {
    return new TimetableRun(
        UUID.randomUUID(),
        DATASET,
        RunStatus.SOLVED,
        createdAt,
        createdAt,
        1,
        1,
        0,
        null,
        null,
        state,
        0,
        null,
        null,
        null);
  }

  private static Timetable solved(Lesson... lessons) {
    return new Timetable(
        TimeGrid.timeslots(),
        List.of(HALL, LAB),
        List.of(),
        List.of(T1, T2),
        new ArrayList<>(List.of(lessons)),
        ConstraintWeights.defaults().overrides());
  }

  private static ImportResult dataset() {
    return new ImportResult(
        List.of(lesson().groups(A, B).spec()),
        List.of(T1),
        List.of(),
        new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0),
        List.of(),
        List.of(),
        List.of(),
        List.of(lesson().groups(OTHER).spec()));
  }

  /** Only {@link #DATASET} exists. */
  private static final class OneDataset extends DatasetService {
    OneDataset() {
      super(null, null, null, null, null, null);
    }

    @Override
    public Optional<ImportResult> load(UUID id) {
      return DATASET.equals(id) ? Optional.of(StudentTimetablesTest.dataset()) : Optional.empty();
    }
  }

  private static final class MemoryStudents extends StudentStore {
    final Map<String, StudentGroup> groups = new HashMap<>();
    boolean replaced;

    MemoryStudents() {
      super(null, null);
    }

    @Override
    public void replace(List<Student> list) {
      replaced = true;
      groups.clear();
      list.forEach(s -> groups.put(s.facultyNumber(), s.group()));
    }

    @Override
    public Optional<StudentGroup> group(String facultyNumber) {
      return Optional.ofNullable(groups.get(facultyNumber));
    }
  }

  private static final class MemoryRuns implements StudentTimetables.Runs {
    final List<TimetableRun> runs = new ArrayList<>();
    final Map<UUID, Timetable> solutions = new HashMap<>();
    CancelledDates cancelled = CancelledDates.none();

    void add(TimetableRun run, @Nullable Timetable solution) {
      runs.add(run);
      if (solution != null) {
        solutions.put(run.id(), solution);
      }
    }

    @Override
    public List<TimetableRun> list() {
      return List.copyOf(runs);
    }

    @Override
    public Optional<List<Sheet>> sheets(TimetableRun run) {
      return StudentTimetables.Runs.super.sheets(run).map(cancelled::mark);
    }

    @Override
    public Optional<Timetable> solution(UUID id) {
      return Optional.ofNullable(solutions.get(id));
    }

    @Override
    public Optional<ImportResult> dataset(UUID id) {
      return Optional.of(StudentTimetablesTest.dataset());
    }
  }
}
