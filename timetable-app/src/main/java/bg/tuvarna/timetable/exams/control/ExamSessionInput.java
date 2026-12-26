package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.planning.entity.RoomType;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.Collection;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import org.jspecify.annotations.Nullable;

/**
 * One exam session document (docs/specs/exams/exam-planning.md, ADR 0012). Fields left out take the
 * defaults of the spec. The REST contract for it is part of #37.
 *
 * @param synthetic true for invented data
 * @param session session settings
 * @param nonExamDays closed days
 * @param exams the exams to plan
 * @param teacherPreferences the teachers' wishes about exam times (F9); none when left out
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ExamSessionInput(
    boolean synthetic,
    Session session,
    @Nullable List<LocalDate> nonExamDays,
    List<ExamInput> exams,
    @Nullable List<PreferenceInput> teacherPreferences) {

  /** A session without teacher wishes. */
  public ExamSessionInput(
      boolean synthetic,
      Session session,
      @Nullable List<LocalDate> nonExamDays,
      List<ExamInput> exams) {
    this(synthetic, session, nonExamDays, exams, null);
  }

  /** The same session with {@code closed} added to its closed days, sorted and without repeats. */
  public ExamSessionInput closedAlsoOn(Collection<LocalDate> closed) {
    if (closed.isEmpty()) {
      return this;
    }
    Set<LocalDate> days = new TreeSet<>(closed);
    if (nonExamDays != null) {
      days.addAll(nonExamDays);
    }
    return new ExamSessionInput(
        synthetic, session, List.copyOf(days), exams, teacherPreferences);
  }

  /**
   * A teacher's wish (F9). Neither {@code dates} nor {@code weekdays}: every exam day; no {@code
   * from}/{@code to}: the whole day. The note is free text and not used.
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  public record PreferenceInput(
      String teacher,
      PreferenceKind kind,
      @Nullable List<LocalDate> dates,
      @Nullable List<DayOfWeek> weekdays,
      @Nullable LocalTime from,
      @Nullable LocalTime to,
      @Nullable String note) {}

  /** Session settings. */
  @JsonIgnoreProperties(ignoreUnknown = true)
  public record Session(
      ExamKind kind,
      StudyForm studyForm,
      @Nullable Integer academicYear,
      @Nullable String semester,
      LocalDate firstDay,
      LocalDate lastDay,
      @Nullable List<DayOfWeek> weekdays,
      @Nullable List<LocalTime> startTimes,
      @Nullable Integer minDaysBetween) {}

  /** A group: subgroup left out means the whole group. */
  @JsonIgnoreProperties(ignoreUnknown = true)
  public record GroupInput(
      String specialty,
      int course,
      @Nullable String language,
      String group,
      @Nullable String subgroup) {}

  /** A slot agreed in advance (rule E10). */
  @JsonIgnoreProperties(ignoreUnknown = true)
  public record FixedSlot(LocalDate date, LocalTime start, @Nullable String room) {}

  /**
   * One exam.
   *
   * @param kind {@code RESIT} for a resit planned in the same session as its regular exam; the
   *     session's kind when left out
   * @param resitOf for a resit, the id of its regular exam in the same document
   */
  @JsonIgnoreProperties(ignoreUnknown = true)
  public record ExamInput(
      String id,
      String discipline,
      @Nullable List<GroupInput> groups,
      List<String> examiners,
      int students,
      @Nullable String form,
      @Nullable Integer durationHours,
      @Nullable RoomType roomType,
      @Nullable List<String> rooms,
      @Nullable String sitting,
      @Nullable FixedSlot fixed,
      @Nullable ExamKind kind,
      @Nullable String resitOf) {}
}
