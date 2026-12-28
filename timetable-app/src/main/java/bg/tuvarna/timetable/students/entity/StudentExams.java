package bg.tuvarna.timetable.students.entity;

import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.util.List;
import java.util.UUID;

/**
 * A student's own exams from every published exam schedule (F8, F10, ticket #493).
 *
 * @param group the student's subgroup
 * @param exams the matching exams by date and start, unplaced ones last
 * @param calendars the stored calendars of the student's exam groups in the matched schedules
 */
public record StudentExams(
    StudentGroup group, List<StudentExams.Found> exams, List<ExamCalendarFile> calendars) {

  public StudentExams {
    exams = List.copyOf(exams);
    calendars = List.copyOf(calendars);
  }

  /**
   * One exam of the student.
   *
   * @param examScheduleId the published exam schedule it comes from
   * @param studyForm the study form of that schedule's session
   * @param exam the exam with its slot and room
   */
  public record Found(UUID examScheduleId, StudyForm studyForm, Exam exam) {}
}
