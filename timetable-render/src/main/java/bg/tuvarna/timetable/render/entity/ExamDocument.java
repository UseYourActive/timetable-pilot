package bg.tuvarna.timetable.render.entity;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * An exam schedule as the official exam pages show it: the input of the HTML export. The contract's
 * {@code ScheduledExam} knows neither the parts of a group nor the regular exam of a resit, so the
 * export has its own records (ADR 0009).
 *
 * @param heading the lines above the tables
 * @param tables the tables in print order
 * @param unplaced the exams without a slot or room, once each
 */
public record ExamDocument(Heading heading, List<Table> tables, List<UnplacedExam> unplaced) {

  public ExamDocument {
    tables = List.copyOf(tables);
    unplaced = List.copyOf(unplaced);
  }

  /**
   * The lines above the tables.
   *
   * @param title the kind of session, such as ИЗПИТНА СЕСИЯ
   * @param studyForm such as "редовно обучение"
   * @param academicYear such as "уч. 2026/2027 г., зимен семестър"; null when the session names
   *     none
   * @param firstDay first exam day
   * @param lastDay last exam day
   */
  public record Heading(
      String title,
      String studyForm,
      @Nullable String academicYear,
      LocalDate firstDay,
      LocalDate lastDay) {}

  /**
   * One table.
   *
   * @param owner whose exams these are; null for the one table of the exams without groups, whose
   *     rows are numbered and name no discipline
   * @param resitColumns true when the place of the resit stands beside that of the regular exam
   * @param rows the rows in print order
   */
  public record Table(@Nullable Owner owner, boolean resitColumns, List<Row> rows) {

    public Table {
      rows = List.copyOf(rows);
    }
  }

  /**
   * The students a table is for.
   *
   * @param course year of study
   * @param group the group as stored; null when the whole course shares the table (part-time)
   * @param specialty the specialty, with the teaching language when it is not Bulgarian
   */
  public record Owner(int course, @Nullable String group, String specialty) {}

  /**
   * One row.
   *
   * @param discipline discipline name
   * @param examiners the examiners, joined with commas
   * @param place where the exam is; null for a resit alone in a table with resit columns
   * @param resit where its resit is; only read in a table with resit columns
   */
  public record Row(
      String discipline, String examiners, @Nullable Place place, @Nullable Place resit) {}

  /** A date, start time and room. */
  public record Place(LocalDate date, LocalTime start, String room) {}

  /**
   * An exam without a slot or room.
   *
   * @param discipline discipline name
   * @param examiners the examiners, joined with commas
   * @param groups its groups, joined with commas; empty when it has none
   * @param resit true for a resit
   */
  public record UnplacedExam(String discipline, String examiners, String groups, boolean resit) {}
}
