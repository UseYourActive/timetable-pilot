package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.UncheckedExaminer;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;
import bg.tuvarna.timetable.planning.entity.AcademicHour;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.TermCalendar;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The classes of a weekly timetable that are held on the exam days of a session, for the rules E17
 * and E18. A part-time class (R9) is held on its own date, inside or outside the term; a weekly
 * class on its weekday in its teaching weeks.
 *
 * @param classes one entry per class and exam day it is held on
 * @param unchecked the examiners who are no teacher of the timetable, or may be several, each once
 */
public record WeeklyClasses(List<WeeklyClass> classes, List<UncheckedExaminer> unchecked) {

  public WeeklyClasses {
    classes = List.copyOf(classes);
    unchecked = List.copyOf(unchecked);
  }

  /**
   * @param timetable a solved weekly timetable; classes without a time or a room are left out
   * @param termStart the first teaching day; week 1 is the Monday-to-Sunday week that holds it
   * @param session the exam problem, for its exam days and examiners
   */
  public static WeeklyClasses of(Timetable timetable, LocalDate termStart, ExamSchedule session) {
    ExaminerNames names = new ExaminerNames(timetable.getTeachers());
    Map<String, List<String>> examinersOfTeacher = new HashMap<>();
    List<UncheckedExaminer> unchecked = new ArrayList<>();
    session.getExams().stream()
        .flatMap(exam -> exam.getExaminers().stream())
        .distinct()
        .forEach(examiner -> {
          List<String> teachers = names.find(examiner);
          if (teachers.size() == 1) {
            examinersOfTeacher
                .computeIfAbsent(teachers.getFirst(), id -> new ArrayList<>())
                .add(examiner);
          } else {
            unchecked.add(
                new UncheckedExaminer(
                    examiner,
                    teachers.isEmpty()
                        ? UncheckedExaminer.Reason.NOT_FOUND
                        : UncheckedExaminer.Reason.AMBIGUOUS));
          }
        });
    List<Lesson> placed = timetable.getLessons().stream().filter(Lesson::isAssigned).toList();
    List<WeeklyClass> classes =
        session.getSlots().stream()
            .map(ExamSlot::date)
            .distinct()
            .flatMap(date ->
                placed.stream()
                    .filter(lesson -> isHeldOn(lesson, date, TermCalendar.week(termStart, date)))
                    .map(lesson ->
                        weeklyClass(
                            lesson,
                            date,
                            examinersOfTeacher.getOrDefault(lesson.getTeacher().id(), List.of()))))
            .toList();
    return new WeeklyClasses(classes, unchecked);
  }

  private static boolean isHeldOn(Lesson lesson, LocalDate date, int week) {
    LocalDate own = lesson.slot().date();
    // The weeks of a part-time class are only a placeholder; its date alone decides.
    return own != null
        ? own.equals(date)
        : lesson.getDay() == date.getDayOfWeek() && lesson.getWeeks().contains(week);
  }

  private static WeeklyClass weeklyClass(Lesson lesson, LocalDate date, List<String> examiners) {
    List<AcademicHour> grid = lesson.isDated() ? TimeGrid.partTimeHours() : TimeGrid.hours();
    int lastHour = Math.min(lesson.getEndHour() - 1, TimeGrid.HOURS_PER_DAY);
    return new WeeklyClass(
        lesson.getId(),
        date,
        grid.get(lesson.getStartHour() - 1).start(),
        grid.get(lastHour - 1).end(),
        lesson.assignedRoom().id(),
        lesson.getSpec().subject(),
        lesson.getType(),
        lesson.getTeacher().name(),
        examiners);
  }
}
