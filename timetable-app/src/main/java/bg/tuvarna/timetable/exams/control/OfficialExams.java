package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.GroupInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.Session;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/**
 * Turns the official schedules ({@code data/umo/exams/exams.json}, see
 * docs/reference/exam-findings.md) into solver input: groups, teachers and disciplines are kept;
 * date, hour and room are left to the solver.
 */
public final class OfficialExams {

  /** Students per group when nothing says otherwise (question E3). */
  static final int GROUP_SIZE = 30;

  /** Full-time regular session of winter 2026/2027. */
  static final LocalDate REGULAR_FIRST = LocalDate.of(2027, 1, 11);

  static final LocalDate REGULAR_LAST = LocalDate.of(2027, 1, 30);

  /** Full-time resit session of winter 2026/2027. */
  static final LocalDate RESIT_FIRST = LocalDate.of(2027, 2, 1);

  static final LocalDate RESIT_LAST = LocalDate.of(2027, 2, 6);

  /** Part-time session of winter 2026/2027: regular exams and their resits in one plan. */
  static final LocalDate PART_TIME_FIRST = LocalDate.of(2026, 10, 17);

  static final LocalDate PART_TIME_LAST = LocalDate.of(2027, 1, 9);

  /** Part-time exams are held on Fridays and Saturdays (95% of the published rows). */
  static final List<DayOfWeek> PART_TIME_WEEKDAYS = List.of(DayOfWeek.FRIDAY, DayOfWeek.SATURDAY);

  /** Group name of a part-time course: the whole course sits together. */
  static final String PART_TIME_GROUP = "з";

  private OfficialExams() {}

  /**
   * The full-time regular session: published rows with the same discipline, teacher, date and hour
   * are one sitting (537 rows, 438 sittings). Any room type is allowed, as the sheets use halls,
   * seminar rooms and labs alike.
   */
  public static ExamSessionInput fullTimeRegular(JsonNode root) {
    Map<String, List<JsonNode>> sittings = new LinkedHashMap<>();
    for (JsonNode row : root.path("regular")) {
      String key =
          row.path("discipline").asText()
              + "|"
              + row.path("teacher").asText()
              + "|"
              + row.path("date").asText()
              + "|"
              + row.path("hour").asText();
      sittings.computeIfAbsent(key, k -> new ArrayList<>()).add(row);
    }
    List<ExamInput> exams = new ArrayList<>();
    int number = 0;
    for (List<JsonNode> rows : sittings.values()) {
      JsonNode first = rows.get(0);
      Set<GroupInput> groups = new LinkedHashSet<>();
      for (JsonNode row : rows) {
        groups.add(
            new GroupInput(
                row.path("specialty").asText(),
                row.path("course").asInt(),
                null,
                row.path("stream").asText() + "." + row.path("group").asText(),
                null));
      }
      number++;
      exams.add(
          new ExamInput(
              "ft-" + number,
              first.path("discipline").asText(),
              List.copyOf(groups),
              examiners(first.path("teacher").asText()),
              GROUP_SIZE * groups.size(),
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null));
    }
    return new ExamSessionInput(
        false,
        new Session(
            ExamKind.REGULAR,
            StudyForm.FULL_TIME,
            2026,
            "ZIMEN",
            REGULAR_FIRST,
            REGULAR_LAST,
            null,
            null,
            null),
        List.of(),
        exams);
  }

  /**
   * The full-time resit session, planned per teacher as the university publishes it: one entry per
   * teacher, without groups; the room only needs one seat (question E3).
   */
  public static ExamSessionInput fullTimeResit(JsonNode root) {
    Map<String, String> departments = new LinkedHashMap<>();
    for (JsonNode row : root.path("resit")) {
      departments.putIfAbsent(row.path("teacher").asText(), row.path("department").asText());
    }
    List<ExamInput> exams = new ArrayList<>();
    int number = 0;
    for (Map.Entry<String, String> teacher : departments.entrySet()) {
      number++;
      exams.add(
          new ExamInput(
              "ft-resit-" + number,
              "Поправителни изпити (" + teacher.getValue() + ")",
              List.of(),
              List.of(teacher.getKey()),
              1,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null));
    }
    return new ExamSessionInput(
        false,
        new Session(
            ExamKind.RESIT,
            StudyForm.FULL_TIME,
            2026,
            "ZIMEN",
            RESIT_FIRST,
            RESIT_LAST,
            null,
            null,
            null),
        List.of(),
        exams);
  }

  /**
   * The part-time session: each published row is a regular exam of the whole course and its resit,
   * planned together; the resit must come on a later day (rule E16).
   */
  public static ExamSessionInput partTime(JsonNode root) {
    List<ExamInput> exams = new ArrayList<>();
    int number = 0;
    for (JsonNode row : root.path("partTime")) {
      number++;
      List<GroupInput> groups =
          List.of(
              new GroupInput(
                  row.path("specialty").asText(),
                  row.path("course").asInt(),
                  null,
                  PART_TIME_GROUP,
                  null));
      List<String> examiners = examiners(row.path("teacher").asText());
      String regularId = "pt-" + number;
      String discipline = row.path("discipline").asText();
      exams.add(partTimeExam(regularId, discipline, groups, examiners, ExamKind.REGULAR, null));
      exams.add(
          partTimeExam(
              regularId + "-resit", discipline, groups, examiners, ExamKind.RESIT, regularId));
    }
    return new ExamSessionInput(
        false,
        new Session(
            ExamKind.REGULAR,
            StudyForm.PART_TIME,
            2026,
            "ZIMEN",
            PART_TIME_FIRST,
            PART_TIME_LAST,
            PART_TIME_WEEKDAYS,
            null,
            null),
        List.of(),
        exams);
  }

  private static ExamInput partTimeExam(
      String id,
      String discipline,
      List<GroupInput> groups,
      List<String> examiners,
      ExamKind kind,
      @Nullable String resitOf) {
    return new ExamInput(
        id,
        discipline,
        groups,
        examiners,
        GROUP_SIZE,
        null,
        null,
        null,
        null,
        null,
        null,
        kind,
        resitOf);
  }

  /** The examiners of a published row: "ас. А и гл.ас. Б" or "А, Б" are two. */
  static List<String> examiners(String teacher) {
    // One space on each side is enough: strip() removes the others, and "\\s+" would be quadratic.
    return Arrays.stream(teacher.split(",|\\sи\\s"))
        .map(String::strip)
        .filter(name -> !name.isEmpty())
        .distinct()
        .toList();
  }
}
