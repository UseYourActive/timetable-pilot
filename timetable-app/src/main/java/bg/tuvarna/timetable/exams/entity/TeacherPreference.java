package bg.tuvarna.timetable.exams.entity;

import bg.tuvarna.timetable.planning.entity.TimeGrid;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * One wish of a teacher about exam times (F9): a problem fact of the exam solver.
 *
 * <p>The wish covers the given dates and weekdays (neither given: every exam day) from {@code from}
 * to {@code to} (missing: the whole day). An exam meets a preferred wish when it lies wholly inside
 * it; it breaks an unwanted or unavailable wish when it overlaps it.
 *
 * @param id unique id, for the solver
 * @param teacher the teacher's name as in {@code exams[].examiners}
 * @param kind preferred, unwanted or unavailable
 * @param dates dates covered
 * @param weekdays weekdays covered
 * @param from start of the time window, or null for the start of the day
 * @param to end of the time window, or null for the end of the day
 */
public record TeacherPreference(
    String id,
    String teacher,
    PreferenceKind kind,
    Set<LocalDate> dates,
    Set<DayOfWeek> weekdays,
    @Nullable LocalTime from,
    @Nullable LocalTime to) {

  private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd.MM.yyyy");
  private static final int DAY_MINUTES = 24 * 60;

  public TeacherPreference {
    dates = Set.copyOf(dates);
    weekdays = Set.copyOf(weekdays);
    if (from != null && to != null && !from.isBefore(to)) {
      throw new IllegalArgumentException(
          "Preference of " + teacher + " ends at " + to + ", not after its start " + from);
    }
  }

  /** True when the wish names the date: by date, by weekday, or neither given. */
  public boolean coversDay(LocalDate date) {
    return (dates.isEmpty() && weekdays.isEmpty())
        || dates.contains(date)
        || weekdays.contains(date.getDayOfWeek());
  }

  private int fromMinute() {
    return from == null ? 0 : from.getHour() * 60 + from.getMinute();
  }

  private int toMinute() {
    return to == null ? DAY_MINUTES : to.getHour() * 60 + to.getMinute();
  }

  /** True when the placed exam runs wholly inside the wish. */
  public boolean contains(Exam exam) {
    return contains(exam.assignedSlot(), exam.getDurationHours());
  }

  /** True when an exam of the given length at the slot runs wholly inside the wish. */
  public boolean contains(ExamSlot slot, int durationHours) {
    int start = slot.startMinute();
    return coversDay(slot.date())
        && start >= fromMinute()
        && start + Exam.minutes(durationHours) <= toMinute();
  }

  /** True when the placed exam runs at least partly inside the wish. */
  public boolean overlaps(Exam exam) {
    return overlaps(exam.assignedSlot(), exam.getDurationHours());
  }

  /** True when an exam of the given length at the slot runs at least partly inside the wish. */
  public boolean overlaps(ExamSlot slot, int durationHours) {
    int start = slot.startMinute();
    return coversDay(slot.date())
        && start < toMinute()
        && start + Exam.minutes(durationHours) > fromMinute();
  }

  @Override
  public String toString() {
    List<String> days = new ArrayList<>();
    weekdays.stream().sorted().map(TimeGrid::dayLabel).forEach(days::add);
    dates.stream().sorted().map(DATE::format).forEach(days::add);
    String when =
        (days.isEmpty() ? "всеки ден" : String.join(", ", days))
            + (from == null && to == null
                ? ""
                : " " + (from == null ? "" : from) + "–" + (to == null ? "" : to));
    return teacher + ": " + label(kind) + " " + when;
  }

  private static String label(PreferenceKind kind) {
    return switch (kind) {
      case PREFERRED -> "предпочита";
      case UNWANTED -> "не желае";
      case UNAVAILABLE -> "не може";
    };
  }

  /** Readable list of several wishes. */
  public static String describe(List<TeacherPreference> preferences) {
    return preferences.stream().map(TeacherPreference::toString).collect(Collectors.joining("; "));
  }
}
