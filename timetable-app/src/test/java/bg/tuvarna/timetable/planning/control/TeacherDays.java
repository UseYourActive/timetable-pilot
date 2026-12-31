package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.CalendarDay;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The days on which the teachers have weekly classes (#996), counted without weights and on its
 * own, not with the rule R20, so that it also works when the rule is off. The hours of a day are
 * those of {@link DayLoad#occupiedHours}; a class with a time and without a room counts, a
 * part-time date does not.
 *
 * @param tooLong days with more than {@link #LIMIT} academic hours
 * @param days days of a teacher with at least one class
 * @param excessHours the hours above the limit, over all days
 * @param longest the hours of the longest day; 0 without any class
 */
record TeacherDays(int tooLong, int days, int excessHours, int longest) {

  /** The longest teacher day in the official timetable of one semester. */
  static final int LIMIT = 8;

  private record TeacherDay(String teacherId, CalendarDay day) {}

  static TeacherDays of(Timetable timetable) {
    Map<TeacherDay, List<Lesson>> days = new HashMap<>();
    for (Lesson lesson : timetable.getLessons()) {
      if (lesson.getTimeslot() != null && !lesson.isDated()) {
        days.computeIfAbsent(
                new TeacherDay(lesson.getTeacher().id(), lesson.getCalendarDay()),
                k -> new ArrayList<>())
            .add(lesson);
      }
    }
    int tooLong = 0;
    int excess = 0;
    int longest = 0;
    for (List<Lesson> day : days.values()) {
      int hours = DayLoad.occupiedHours(day);
      longest = Math.max(longest, hours);
      if (hours > LIMIT) {
        tooLong++;
        excess += hours - LIMIT;
      }
    }
    return new TeacherDays(tooLong, days.size(), excess, longest);
  }

  @Override
  public String toString() {
    return "%d of %d, hours too many %d, longest day %d"
        .formatted(tooLong, days, excessHours, longest);
  }
}
