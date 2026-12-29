package bg.tuvarna.timetable.commons.boundary;

import bg.tuvarna.timetable.api.model.CalendarLink;
import bg.tuvarna.timetable.api.model.ExamKind;
import bg.tuvarna.timetable.api.model.ScheduledExam;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.export.entity.ExamCalendarFile;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/**
 * Maps exams and their calendar files to the contract, for the exam schedules and the student's own
 * exams (tickets #37, #259, #493), so both resources answer with the same shape.
 */
public final class ExamMappers {

  /** Prefix of the subscription addresses of exam calendars. */
  public static final String CALENDARS = "/api/exam-calendars/";

  private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

  private ExamMappers() {}

  /** An exam with its date, start and room when it is placed. */
  public static ScheduledExam exam(Exam exam) {
    ScheduledExam out =
        new ScheduledExam()
            .id(exam.getId())
            .discipline(exam.getDiscipline())
            .kind(ExamKind.fromValue(exam.getKind().name()))
            .examiners(exam.getExaminers())
            .groups(exam.getGroups().stream().map(StudentGroup::toString).toList())
            .students(exam.getStudents())
            .durationHours(exam.getDurationHours());
    if (exam.getSlot() != null) {
      out.date(exam.assignedSlot().date()).start(time(exam.assignedSlot().start()));
    }
    if (exam.getRoom() != null) {
      out.room(exam.assignedRoom().id());
    }
    return out;
  }

  /** A start time as the contract writes it, such as 08:00. */
  public static String time(LocalTime start) {
    return start.format(HH_MM);
  }

  /** A stored exam calendar with its subscription address. */
  public static CalendarLink link(ExamCalendarFile file) {
    return new CalendarLink()
        .key(file.key())
        .name(file.name())
        .kind(file.isGroup() ? CalendarLink.KindEnum.GROUP : CalendarLink.KindEnum.TEACHER)
        .url(CALENDARS + file.key());
  }
}
