package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonCancellation;
import bg.tuvarna.timetable.planning.entity.TermCalendar;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Objects;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * Decides whether the record that a weekly class is not held on one date (F2) applies to a
 * timetable. Every reason is a Bulgarian sentence for the user.
 */
public final class LessonCancellations {

  private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd.MM.yyyy");

  private LessonCancellations() {}

  /**
   * Why a class is not held on a date anyway, so nothing can be cancelled there.
   *
   * @param lesson the class as the timetable has it; null when the timetable does not know it
   * @param date the date asked about
   * @param termStart the first teaching day; week 1 is the Monday-to-Sunday week that holds it
   * @param calendar the non-teaching days
   * @return the reason, or empty when the class is held on the date
   */
  public static Optional<String> whyNotHeld(
      @Nullable Lesson lesson, LocalDate date, LocalDate termStart, AcademicCalendar calendar) {
    if (lesson == null) {
      return Optional.of("Няма такова занятие в разписа");
    }
    if (!lesson.isAssigned()) {
      return Optional.of("Занятието няма ден, час и зала в този разпис");
    }
    if (lesson.isDated()) {
      return Optional.of("Занятието е задочно; само седмично занятие може да отпадне на дата");
    }
    if (lesson.getDay() != date.getDayOfWeek()) {
      return Optional.of(
          "Денят на занятието е "
              + TimeGrid.dayLabel(lesson.getDay())
              + ", а "
              + DATE.format(date)
              + " г. е "
              + TimeGrid.dayLabel(date.getDayOfWeek()));
    }
    if (date.isBefore(termStart)) {
      return Optional.of(
          DATE.format(date)
              + " г. е преди началото на семестъра ("
              + DATE.format(termStart)
              + " г.)");
    }
    int week = TermCalendar.week(termStart, date);
    if (!lesson.getWeeks().contains(week)) {
      return Optional.of(
          "Занятието не се провежда в седмица " + week + " (" + DATE.format(date) + " г.)");
    }
    return calendar.days().stream()
        .filter(day -> !date.isBefore(day.first()) && !date.isAfter(day.last()))
        .findFirst()
        .map(day -> DATE.format(date) + " г. е неучебен ден: " + day.name());
  }

  /**
   * The class, when it is held on the date.
   *
   * @throws IllegalArgumentException with the reason of {@link #whyNotHeld} when it is not
   */
  public static Lesson requireHeld(
      @Nullable Lesson lesson, LocalDate date, LocalDate termStart, AcademicCalendar calendar) {
    whyNotHeld(lesson, date, termStart, calendar)
        .ifPresent(reason -> {
          throw new IllegalArgumentException(reason);
        });
    return Objects.requireNonNull(lesson);
  }

  /**
   * Why a stored record does not apply to a timetable: the class is not held on the date there, or
   * it now starts at another hour than when it was recorded.
   *
   * @param stored the record
   * @param lesson the class of the record in that timetable; null when it does not know it
   * @param termStart the first teaching day
   * @param calendar the non-teaching days
   * @return the reason, or empty when the record applies
   */
  public static Optional<String> whyNotApplied(
      LessonCancellation stored,
      @Nullable Lesson lesson,
      LocalDate termStart,
      AcademicCalendar calendar) {
    Optional<String> notHeld = whyNotHeld(lesson, stored.date(), termStart, calendar);
    if (notHeld.isPresent() || lesson == null || lesson.getStartHour() == stored.startHour()) {
      return notHeld;
    }
    return Optional.of(
        "Занятието вече започва в "
            + TimeGrid.hour(lesson.getStartHour()).start()
            + ", а е отбелязано за "
            + TimeGrid.hour(stored.startHour()).start());
  }
}
