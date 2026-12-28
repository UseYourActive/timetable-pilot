package bg.tuvarna.timetable.students.control;

import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.export.control.SheetBuilder;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.planning.control.SheetCache;
import bg.tuvarna.timetable.planning.control.TimetableService;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Publication;
import bg.tuvarna.timetable.planning.entity.PublicationState;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableRun;
import bg.tuvarna.timetable.students.entity.Student;
import bg.tuvarna.timetable.students.entity.StudentList;
import bg.tuvarna.timetable.students.entity.StudentSheets;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.time.OffsetDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;

/** Imports the faculty numbers and finds a student's published timetable by number (F10, #42). */
@ApplicationScoped
public class StudentTimetables {

  private final StudentStore students;
  private final DatasetService datasets;
  private final Runs timetables;

  @Inject
  public StudentTimetables(
      StudentStore students,
      DatasetService datasets,
      TimetableService timetables,
      SheetCache sheets) {
    this(
        students,
        datasets,
        new Runs() {
          @Override
          public List<TimetableRun> list() {
            return timetables.list(false);
          }

          @Override
          public Optional<Timetable> solution(UUID id) {
            return timetables.solution(id);
          }

          @Override
          public Optional<ImportResult> dataset(UUID id) {
            return timetables.dataset(id);
          }

          @Override
          public Optional<List<Sheet>> sheets(TimetableRun run) {
            return sheets.sheets(run).map(SheetCache.Sheets::sheets);
          }
        });
  }

  StudentTimetables(StudentStore students, DatasetService datasets, Runs timetables) {
    this.students = students;
    this.datasets = datasets;
    this.timetables = timetables;
  }

  /** The part of the timetable runs a lookup reads; a seam for unit tests. */
  interface Runs {
    /** Every run that is not cancelled. */
    List<TimetableRun> list();

    Optional<Timetable> solution(UUID id);

    Optional<ImportResult> dataset(UUID id);

    /** Every sheet of a run, unfiltered; the server reads them from memory (ticket #423). */
    default Optional<List<Sheet>> sheets(TimetableRun run) {
      return solution(run.id())
          .map(timetable -> SheetCache.of(timetable, dataset(run.id()).orElse(null)).sheets());
    }
  }

  /**
   * Replaces the list with a file whose groups are subgroups of the dataset.
   *
   * @return the stored students, or empty when the dataset does not exist
   * @throws IllegalArgumentException when a line is wrong; nothing is stored then
   */
  public Optional<List<Student>> importList(UUID datasetId, String csv) {
    Optional<ImportResult> dataset = datasets.load(datasetId);
    if (dataset.isEmpty()) {
      return Optional.empty();
    }
    List<Student> list = StudentList.parse(csv, groups(dataset.get()));
    students.replace(list);
    return Optional.of(list);
  }

  static Set<StudentGroup> groups(ImportResult dataset) {
    Set<StudentGroup> groups = new TreeSet<>();
    Stream.concat(dataset.lessons().stream(), dataset.partTimeLessons().stream())
        .map(LessonSpec::groups)
        .forEach(groups::addAll);
    return groups;
  }

  /**
   * The sheets of the student's group in the newest published timetable that has the group,
   * narrowed to the subgroup; a sheet without a class of the subgroup is left out, and a timetable
   * without any counts as one without the group. Drafts and cancelled timetables are never used.
   *
   * @return empty for an unknown or malformed number and for a number without a published timetable
   *     alike
   */
  public Optional<StudentSheets> lookup(String facultyNumber) {
    String number = StudentList.normalize(facultyNumber);
    if (number == null) {
      return Optional.empty();
    }
    Optional<StudentGroup> group = students.group(number);
    if (group.isEmpty()) {
      return Optional.empty();
    }
    for (TimetableRun run : published()) {
      Optional<List<Sheet>> sheets = sheets(run, group.get());
      if (sheets.isPresent()) {
        return Optional.of(new StudentSheets(run.id(), group.get().subgroup(), sheets.get()));
      }
    }
    return Optional.empty();
  }

  private List<TimetableRun> published() {
    return timetables.list().stream()
        .filter(run -> isPublished(run.publication()))
        .sorted(
            Comparator.comparing(
                    (TimetableRun run) -> publishedAt(run.publication()),
                    Comparator.nullsLast(Comparator.<OffsetDateTime>reverseOrder()))
                .thenComparing(TimetableRun::createdAt, Comparator.reverseOrder()))
        .toList();
  }

  private static boolean isPublished(@Nullable PublicationState publication) {
    return publication != null && publication.state() == Publication.PUBLISHED;
  }

  private static @Nullable OffsetDateTime publishedAt(@Nullable PublicationState publication) {
    return publication == null ? null : publication.publishedAt();
  }

  private Optional<List<Sheet>> sheets(TimetableRun run, StudentGroup group) {
    Optional<List<Sheet>> all = timetables.sheets(run);
    if (all.isEmpty()) {
      return Optional.empty();
    }
    List<Sheet> sheets =
        all.get().stream()
            .filter(sheet -> matches(sheet, group))
            .map(sheet -> SheetBuilder.forSubgroup(sheet, group.subgroup()))
            .filter(sheet -> !sheet.entries().isEmpty())
            .toList();
    return sheets.isEmpty() ? Optional.empty() : Optional.of(sheets);
  }

  static boolean matches(Sheet sheet, StudentGroup group) {
    return sheet.specialty().equals(group.specialty())
        && sheet.course() == group.course()
        && sheet.language().equals(group.language())
        && sheet.group().equals(group.group())
        && sheet.subgroups().contains(group.subgroup());
  }
}
