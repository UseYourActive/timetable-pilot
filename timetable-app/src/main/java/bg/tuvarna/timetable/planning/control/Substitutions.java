package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Substitution;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TermCalendar;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Turns dated absences into the classes that need a substitute: the classes of the absent teacher
 * held on that date, at hours that overlap the absence. A part-time class (R9) is held on its own
 * date, inside or outside the term; a weekly class on its weekday in its teaching weeks.
 */
public final class Substitutions {

  private Substitutions() {}

  /**
   * @param timetable a solved timetable
   * @param absences one-off absences
   * @param termStart the first teaching day; week 1 is the Monday-to-Sunday week that holds it
   * @return one entry per class to cover, plus one entry (without a class) for every absence
   *     without a class of that teacher on its date; sorted by date
   */
  public static List<Substitution> find(
      Timetable timetable, List<DatedAbsence> absences, LocalDate termStart) {
    Map<String, String> names =
        timetable.getTeachers().stream()
            .collect(Collectors.toMap(Teacher::id, Teacher::name, (a, b) -> a));
    List<Substitution> out = new ArrayList<>();
    for (DatedAbsence absence : absences) {
      String name = names.getOrDefault(absence.teacherId(), absence.teacherId());
      int termWeek = TermCalendar.week(termStart, absence.date());
      int week = termWeek > WeekSet.MAX_WEEK ? 0 : termWeek;
      List<Lesson> hit =
          timetable.getLessons().stream()
              .filter(Lesson::isAssigned)
              .filter(l -> l.getTeacher().id().equals(absence.teacherId()))
              .filter(l -> isMissed(l, absence, week))
              .sorted(Comparator.comparingInt(Lesson::getStartHour))
              .toList();
      if (hit.isEmpty()) {
        out.add(new Substitution(absence, name, week, null));
      }
      hit.forEach(l -> out.add(new Substitution(absence, name, week, l)));
    }
    out.sort(
        Comparator.comparing(Substitution::date)
            .thenComparing(Substitution::teacherName)
            .thenComparing(
                s -> s.lesson() == null ? 0 : s.lesson().getStartHour(),
                Comparator.naturalOrder()));
    return out;
  }

  private static boolean isMissed(Lesson lesson, DatedAbsence absence, int week) {
    LocalDate date = lesson.slot().date();
    if (date != null) {
      // The weeks of a part-time class are only a placeholder; its date alone decides.
      return absence.overlaps(date, lesson.getStartHour(), lesson.getHours());
    }
    return week > 0
        && lesson.getDay() == absence.date().getDayOfWeek()
        && lesson.getWeeks().contains(week)
        && overlaps(lesson, absence);
  }

  /** The hours of a weekly class; a part-time class has the hours of its own grid. */
  private static boolean overlaps(Lesson lesson, DatedAbsence absence) {
    for (int hour = lesson.getStartHour(); hour < lesson.getEndHour(); hour++) {
      if (hour <= TimeGrid.HOURS_PER_DAY
          && TimeGrid.hour(hour).overlaps(absence.from(), absence.to())) {
        return true;
      }
    }
    return false;
  }
}
