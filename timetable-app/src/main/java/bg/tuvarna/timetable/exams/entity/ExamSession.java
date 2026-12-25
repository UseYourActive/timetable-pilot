package bg.tuvarna.timetable.exams.entity;

import java.time.LocalDate;

/**
 * The session an exam schedule is planned for, with the minimum gaps that apply to it (F8).
 *
 * @param kind regular or resit session; a regular session of part-time students may also hold the
 *     resits of its exams
 * @param studyForm full-time or part-time
 * @param firstDay first day, inclusive
 * @param lastDay last day, inclusive
 * @param regularGap minimum days between two regular exams of a group
 * @param resitGap minimum days between two exams of a group when one of them is a resit
 */
public record ExamSession(
    ExamKind kind,
    StudyForm studyForm,
    LocalDate firstDay,
    LocalDate lastDay,
    int regularGap,
    int resitGap) {

  public ExamSession {
    if (firstDay.isAfter(lastDay)) {
      throw new IllegalArgumentException(
          "Session ends before it starts: " + firstDay + " " + lastDay);
    }
    if (regularGap < 1 || resitGap < 1) {
      throw new IllegalArgumentException("Minimum days between exams must be at least 1");
    }
  }

  /** The minimum gap between two exams of one group. */
  public int minDaysBetween(Exam first, Exam second) {
    return first.getKind() == ExamKind.REGULAR && second.getKind() == ExamKind.REGULAR
        ? regularGap
        : resitGap;
  }
}
