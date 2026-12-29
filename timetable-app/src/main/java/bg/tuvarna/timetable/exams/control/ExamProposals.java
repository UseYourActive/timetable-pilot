package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.GroupInput;
import bg.tuvarna.timetable.exams.entity.Semester;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import jakarta.enterprise.context.ApplicationScoped;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Proposes the exams of a full-time regular session from the lectures of a dataset: one per
 * discipline and whole group (docs/specs/exams/exam-planning.md, ADR 0012). The perfokarta does not
 * say how a discipline is assessed, so staff choose from the list. Nothing is stored.
 */
@ApplicationScoped
public class ExamProposals {

  private static final Pattern ACADEMIC_YEAR = Pattern.compile("(\\d{4})/\\d{4}");

  /** The year of lectures that name none: older than every other. */
  private static final int NO_YEAR = 0;

  private final DatasetService datasets;

  public ExamProposals(DatasetService datasets) {
    this.datasets = datasets;
  }

  /** The proposal for a stored dataset; empty when there is no such dataset. */
  public Optional<ExamProposal> propose(UUID datasetId, Semester semester) {
    return datasets.load(datasetId).map(dataset -> from(dataset.lessons(), semester));
  }

  /** One exam: a discipline of a whole group. */
  private record Key(
      String specialty, int course, String language, String group, String discipline)
      implements Comparable<Key> {

    /** Group numbers are digits, so the shorter is the smaller: 2 comes before 10. */
    private static final Comparator<Key> ORDER =
        Comparator.comparing(Key::specialty)
            .thenComparingInt(Key::course)
            .thenComparing(Key::language)
            .thenComparingInt(key -> key.group().length())
            .thenComparing(Key::group)
            .thenComparing(Key::discipline);

    static Key of(StudentGroup group, String discipline) {
      return new Key(
          group.specialty(), group.course(), group.language(), group.group(), discipline);
    }

    @Override
    public int compareTo(Key other) {
      return ORDER.compare(this, other);
    }
  }

  /**
   * The proposed exams of the newest academic year with a lecture in the semester.
   *
   * @param lessons the full-time weekly classes of a dataset
   * @param semester the semester before the session
   */
  static ExamProposal from(List<LessonSpec> lessons, Semester semester) {
    List<LessonSpec> lectures =
        lessons.stream()
            .filter(lesson -> lesson.type() == LessonType.LECTURE)
            .filter(lesson -> lesson.semester().equals(semester.label()))
            .toList();
    int newest = lectures.stream().mapToInt(ExamProposals::year).max().orElse(NO_YEAR);
    Map<Key, TreeSet<String>> examiners = new TreeMap<>();
    for (LessonSpec lecture : lectures) {
      if (year(lecture) == newest) {
        for (StudentGroup group : lecture.groups()) {
          examiners
              .computeIfAbsent(Key.of(group, lecture.subject()), key -> new TreeSet<>())
              .add(lecture.teacher().name());
        }
      }
    }
    List<ExamInput> exams = new ArrayList<>();
    examiners.forEach((key, names) -> exams.add(exam(exams.size() + 1, key, List.copyOf(names))));
    return new ExamProposal(semester, newest == NO_YEAR ? null : newest, exams);
  }

  private static int year(LessonSpec lesson) {
    Matcher matcher = ACADEMIC_YEAR.matcher(lesson.academicYear());
    return matcher.matches() ? Integer.parseInt(matcher.group(1)) : NO_YEAR;
  }

  /** What staff did not decide yet is left out, so the defaults of the import apply. */
  private static ExamInput exam(int number, Key key, List<String> examiners) {
    return new ExamInput(
        "exam-" + number,
        key.discipline(),
        List.of(new GroupInput(key.specialty(), key.course(), key.language(), key.group(), null)),
        examiners,
        OfficialExams.GROUP_SIZE,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null);
  }
}
