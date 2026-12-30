package bg.tuvarna.timetable.exams.entity;

import bg.tuvarna.timetable.planning.entity.LessonType;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

/**
 * One class of the weekly timetable on one exam day of the session (rules E17, E18).
 *
 * @param lessonId the class of the weekly timetable
 * @param date the day it is held on
 * @param start when it begins
 * @param end when it ends
 * @param roomId the room it is held in
 * @param discipline discipline name
 * @param type kind of class
 * @param teacher the teacher's name as in the weekly timetable
 * @param examiners the examiners of the session who are this teacher, as the exams name them
 */
public record WeeklyClass(
    String lessonId,
    LocalDate date,
    LocalTime start,
    LocalTime end,
    String roomId,
    String discipline,
    LessonType type,
    String teacher,
    List<String> examiners) {

  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("dd.MM.yyyy 'г.'");

  public WeeklyClass {
    examiners = List.copyOf(examiners);
  }

  /** Minutes the exam and the class run at once; 0 for an exam without a slot. */
  public int overlapMinutes(Exam exam) {
    ExamSlot slot = exam.getSlot();
    if (slot == null || !slot.date().equals(date)) {
      return 0;
    }
    return Math.max(
        0, Math.min(exam.endMinute(), minute(end)) - Math.max(exam.startMinute(), minute(start)));
  }

  /** True when the teacher of the class is an examiner of the exam. */
  public boolean isTaughtByExaminerOf(Exam exam) {
    return examiners.stream().anyMatch(exam.getExaminers()::contains);
  }

  private static int minute(LocalTime time) {
    return time.toSecondOfDay() / 60;
  }

  /** The class for the explanation of a broken rule (F15). */
  @Override
  public String toString() {
    return "занятие "
        + type.label()
        + " "
        + discipline
        + " – "
        + DAY.format(date)
        + " "
        + start
        + "–"
        + end
        + ", "
        + roomId
        + " ["
        + teacher
        + "]";
  }
}
