package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSessionInfo;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.Semester;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.render.entity.ExamDocument;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * Lays an exam schedule out like the official exam pages, for the HTML export (F12): which exam
 * stands in which table, beside which resit and in which order.
 */
public final class ExamDocuments {

  private static final Pattern DIGITS_OR_TEXT = Pattern.compile("\\d+|\\D+");

  /** Group names with their numbers compared as numbers: 1.2 before 1.10. */
  static final Comparator<String> BY_NUMBERS = ExamDocuments::compareByNumbers;

  private static final Comparator<StudentGroup> TABLE_ORDER =
      Comparator.comparingInt(StudentGroup::course)
          .thenComparing(StudentGroup::specialty)
          .thenComparing(StudentGroup::language)
          .thenComparing(StudentGroup::group, BY_NUMBERS)
          .thenComparing(StudentGroup::subgroup);

  private static final Comparator<Exam> BY_NAME =
      Comparator.comparing(Exam::getDiscipline).thenComparing(Exam::getId);

  private static final Comparator<@Nullable ExamSlot> SLOTS =
      Comparator.nullsLast(Comparator.naturalOrder());

  private final Map<String, Exam> byId;
  private final boolean partTime;

  /** Whether a part-time table shows the resits beside the regular exams. */
  private final boolean resitColumns;

  private ExamDocuments(ExamSchedule schedule, StudyForm studyForm) {
    this.byId =
        schedule.getExams().stream().collect(Collectors.toMap(Exam::getId, Function.identity()));
    this.partTime = studyForm == StudyForm.PART_TIME;
    this.resitColumns =
        partTime
            && schedule.getExams().stream().map(Exam::getKind).distinct().count()
                == ExamKind.values().length;
  }

  /**
   * The document of a schedule.
   *
   * @param schedule the exams with their places
   * @param session the settings of its session
   * @param group only this group, as {@link StudentGroup#toString} writes it; null or blank for all
   * @param teacher only this examiner; null or blank for all
   */
  public static ExamDocument of(
      ExamSchedule schedule,
      ExamSessionInfo session,
      @Nullable String group,
      @Nullable String teacher) {
    return new ExamDocuments(schedule, session.studyForm())
        .document(schedule.getExams(), session, blankToNull(group), blankToNull(teacher));
  }

  private static @Nullable String blankToNull(@Nullable String value) {
    return value == null || value.isBlank() ? null : value;
  }

  private ExamDocument document(
      List<Exam> exams, ExamSessionInfo session, @Nullable String group, @Nullable String teacher) {
    Map<StudentGroup, List<Exam>> ofGroups = new TreeMap<>(TABLE_ORDER);
    List<Exam> withoutGroups = new ArrayList<>();
    List<Exam> unplaced = new ArrayList<>();
    for (Exam exam : exams) {
      List<StudentGroup> groups =
          groupsOf(exam).stream().filter(g -> group == null || group.equals(g.toString())).toList();
      if ((group != null && groups.isEmpty())
          || (teacher != null && !exam.getExaminers().contains(teacher))) {
        continue;
      }
      if (!isPlaced(exam)) {
        unplaced.add(exam);
      } else if (groups.isEmpty()) {
        withoutGroups.add(exam);
      } else {
        groups.stream()
            .map(this::tableOf)
            .distinct()
            .forEach(owner -> ofGroups.computeIfAbsent(owner, o -> new ArrayList<>()).add(exam));
      }
    }
    List<ExamDocument.Table> tables = new ArrayList<>();
    ofGroups.forEach(
        (owner, own) -> tables.add(new ExamDocument.Table(owner(owner), resitColumns, rows(own))));
    if (!withoutGroups.isEmpty()) {
      tables.add(new ExamDocument.Table(null, false, singleRows(withoutGroups)));
    }
    return new ExamDocument(
        heading(session),
        tables,
        unplaced.stream().sorted(BY_NAME).map(this::unplacedExam).toList());
  }

  // ------------------------------------------------------------------ groups

  /** The groups of an exam; a resit without groups has those of its regular exam. */
  private List<StudentGroup> groupsOf(Exam exam) {
    String regularId = exam.getRegularId();
    if (!exam.getGroups().isEmpty() || exam.getKind() != ExamKind.RESIT || regularId == null) {
      return exam.getGroups();
    }
    Exam regular = byId.get(regularId);
    return regular == null ? List.of() : regular.getGroups();
  }

  /** The identity of the table a group reads: its own, or that of its whole part-time course. */
  private StudentGroup tableOf(StudentGroup group) {
    return partTime
        ? new StudentGroup(group.specialty(), group.course(), group.language(), "", "")
        : group;
  }

  private ExamDocument.Owner owner(StudentGroup table) {
    String language = table.language();
    return new ExamDocument.Owner(
        table.course(),
        partTime ? null : table.label(),
        table.specialty() + ("BULGARIAN".equals(language) ? "" : " (" + language + ")"));
  }

  static int compareByNumbers(String one, String other) {
    List<String> left = parts(one);
    List<String> right = parts(other);
    for (int i = 0; i < Math.min(left.size(), right.size()); i++) {
      int byPart = comparePart(left.get(i), right.get(i));
      if (byPart != 0) {
        return byPart;
      }
    }
    int byLength = Integer.compare(left.size(), right.size());
    return byLength != 0 ? byLength : one.compareTo(other);
  }

  private static List<String> parts(String text) {
    return DIGITS_OR_TEXT.matcher(text).results().map(MatchResult::group).toList();
  }

  private static int comparePart(String one, String other) {
    return Character.isDigit(one.charAt(0)) && Character.isDigit(other.charAt(0))
        ? new BigInteger(one).compareTo(new BigInteger(other))
        : one.compareTo(other);
  }

  // ------------------------------------------------------------------ rows

  private List<ExamDocument.Row> rows(List<Exam> exams) {
    return resitColumns ? pairedRows(exams) : singleRows(exams);
  }

  private static List<ExamDocument.Row> singleRows(List<Exam> exams) {
    return exams.stream()
        .sorted(Comparator.comparing(Exam::assignedSlot).thenComparing(BY_NAME))
        .map(exam -> new ExamDocument.Row(exam.getDiscipline(), examiners(exam), place(exam), null))
        .toList();
  }

  /** A regular exam and the resit beside it; one of them may be missing. */
  private record Pair(Exam first, @Nullable Exam regular, @Nullable Exam resit) {

    /** By the date of the regular exam, resits alone last and among themselves by their own. */
    static final Comparator<Pair> ORDER =
        Comparator.comparing((Pair pair) -> slot(pair.regular()), SLOTS)
            .thenComparing(pair -> slot(pair.resit()), SLOTS)
            .thenComparing(Pair::first, BY_NAME);

    private static @Nullable ExamSlot slot(@Nullable Exam exam) {
      return exam == null ? null : exam.getSlot();
    }

    ExamDocument.Row row() {
      return new ExamDocument.Row(
          first.getDiscipline(),
          regular == null || resit == null ? examiners(first) : examiners(regular, resit),
          regular == null ? null : place(regular),
          resit == null ? null : place(resit));
    }
  }

  private static List<ExamDocument.Row> pairedRows(List<Exam> exams) {
    Map<String, Exam> regulars =
        exams.stream()
            .filter(exam -> exam.getKind() == ExamKind.REGULAR)
            .collect(Collectors.toMap(Exam::getId, Function.identity()));
    Map<String, Exam> partners = new HashMap<>();
    List<Pair> pairs = new ArrayList<>();
    for (Exam exam : exams) {
      if (exam.getKind() == ExamKind.RESIT) {
        String regularId = exam.getRegularId();
        boolean beside =
            regularId != null
                && regulars.containsKey(regularId)
                && partners.putIfAbsent(regularId, exam) == null;
        if (!beside) {
          pairs.add(new Pair(exam, null, exam));
        }
      }
    }
    regulars.values().forEach(exam -> pairs.add(new Pair(exam, exam, partners.get(exam.getId()))));
    return pairs.stream().sorted(Pair.ORDER).map(Pair::row).toList();
  }

  private static boolean isPlaced(Exam exam) {
    return exam.getSlot() != null && exam.getRoom() != null;
  }

  private static ExamDocument.Place place(Exam exam) {
    ExamSlot slot = exam.assignedSlot();
    return new ExamDocument.Place(slot.date(), slot.start(), exam.assignedRoom().id());
  }

  /** The examiners of the exams, each once. */
  private static String examiners(Exam... exams) {
    return List.of(exams).stream()
        .flatMap(exam -> exam.getExaminers().stream())
        .distinct()
        .collect(Collectors.joining(", "));
  }

  private ExamDocument.UnplacedExam unplacedExam(Exam exam) {
    return new ExamDocument.UnplacedExam(
        exam.getDiscipline(),
        examiners(exam),
        groupsOf(exam).stream().map(StudentGroup::toString).collect(Collectors.joining(", ")),
        exam.getKind() == ExamKind.RESIT);
  }

  // ------------------------------------------------------------------ heading

  private static ExamDocument.Heading heading(ExamSessionInfo session) {
    return new ExamDocument.Heading(
        switch (session.kind()) {
          case REGULAR -> "ИЗПИТНА СЕСИЯ";
          case RESIT -> "ПОПРАВИТЕЛНА СЕСИЯ";
        },
        switch (session.studyForm()) {
          case FULL_TIME -> "редовно обучение";
          case PART_TIME -> "задочно обучение";
        },
        academicYear(session.academicYear(), session.semester()),
        session.firstDay(),
        session.lastDay());
  }

  private static @Nullable String academicYear(
      @Nullable Integer year, @Nullable Semester semester) {
    if (year == null) {
      return null;
    }
    String line = "уч. " + year + "/" + (year + 1) + " г.";
    if (semester == null) {
      return line;
    }
    return line
        + switch (semester) {
          case ZIMEN -> ", зимен семестър";
          case LETEN -> ", летен семестър";
        };
  }
}
