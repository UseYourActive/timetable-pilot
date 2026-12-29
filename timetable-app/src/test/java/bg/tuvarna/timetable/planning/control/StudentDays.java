package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.DayOfWeek;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The days of the subgroups in one odd and one even teaching week (#881), counted over the weekly
 * classes with a time and without weights. A joined class counts for a subgroup only until the end
 * of the subgroup's own term.
 *
 * @param days days of a subgroup and week with at least one class
 * @param singleClass those of them with exactly one class
 * @param shortNights evenings with a class until 19:00 or later before a day that starts at 7:15
 */
record StudentDays(int days, int singleClass, int shortNights) {

  /** One odd and one even week. */
  private static final List<Integer> WEEKS = List.of(3, 4);

  /** The exclusive end hour of a class that ends in hour 12 (19:00). */
  private static final int LATE_END = 13;

  private static final int FIRST_HOUR = 1;

  private record GroupWeek(StudentGroup group, int week) {}

  /** What one day of a subgroup holds: the number of classes and where they begin and end. */
  private record Day(int classes, int start, int end) {

    static Day of(Lesson lesson) {
      return new Day(1, lesson.getStartHour(), lesson.getEndHour());
    }

    Day and(Day other) {
      return new Day(
          classes + other.classes, Math.min(start, other.start), Math.max(end, other.end));
    }
  }

  static StudentDays of(Timetable timetable, boolean withSport) {
    Map<GroupWeek, Map<DayOfWeek, Day>> weeks = new HashMap<>();
    for (Lesson lesson : timetable.getLessons()) {
      if (lesson.getTimeslot() == null
          || lesson.isDated()
          || (!withSport && lesson.getType() == LessonType.SPORT)) {
        continue;
      }
      for (StudentGroup group : lesson.getGroups()) {
        for (int week : WEEKS) {
          if (lesson.getSpec().weeksOf(group).contains(week)) {
            weeks
                .computeIfAbsent(new GroupWeek(group, week), k -> new EnumMap<>(DayOfWeek.class))
                .merge(lesson.getDay(), Day.of(lesson), Day::and);
          }
        }
      }
    }
    int days = 0;
    int single = 0;
    int nights = 0;
    for (Map<DayOfWeek, Day> week : weeks.values()) {
      for (Map.Entry<DayOfWeek, Day> entry : week.entrySet()) {
        Day day = entry.getValue();
        Day next = week.get(entry.getKey().plus(1));
        days++;
        if (day.classes() == 1) {
          single++;
        }
        // Monday belongs to the next week, so an evening before it (Sunday) never counts.
        if (day.end() >= LATE_END
            && entry.getKey() != DayOfWeek.SUNDAY
            && next != null
            && next.start() == FIRST_HOUR) {
          nights++;
        }
      }
    }
    return new StudentDays(days, single, nights);
  }

  /** The single-class days in percent of all days; 0 for a timetable without classes. */
  double share() {
    return days == 0 ? 0 : 100.0 * singleClass / days;
  }
}
