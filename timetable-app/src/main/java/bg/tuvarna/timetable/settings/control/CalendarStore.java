package bg.tuvarna.timetable.settings.control;

import bg.tuvarna.timetable.commons.control.SaveLock;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import bg.tuvarna.timetable.settings.entity.PeriodLimit;
import bg.tuvarna.timetable.settings.entity.SettingsChanged;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Event;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * The academic calendar (F6), stored in Postgres: the one list of non-teaching days that part-time
 * planning, exams and calendar files read.
 */
@ApplicationScoped
public class CalendarStore {

  private final NonTeachingDayRepository repository;
  private final SaveLock lock;
  private final @Nullable Event<SettingsChanged> changed;

  /**
   * @param changed fired after a replace that changed the list: the free days of the part-time
   *     period, and so the part-time sheets kept in memory, change with the calendar
   */
  @Inject
  public CalendarStore(
      NonTeachingDayRepository repository,
      SaveLock lock,
      @Nullable Event<SettingsChanged> changed) {
    this.repository = repository;
    this.lock = lock;
    this.changed = changed;
  }

  /** The stored calendar. */
  @Transactional
  public AcademicCalendar calendar() {
    return new AcademicCalendar(
        repository.listAll().stream()
            .map(row -> new NonTeachingDay(row.name, row.firstDay, row.lastDay))
            .toList());
  }

  /**
   * Replaces the whole list; refuses reversed, overlapping and far too long ranges ({@link
   * PeriodLimit}) and leaves the old list. A list equal to the stored one is not a change: nothing
   * is written or announced.
   */
  @Transactional
  public AcademicCalendar replace(List<NonTeachingDay> days) {
    days.forEach(day -> PeriodLimit.check(day.name(), day.first(), day.last()));
    AcademicCalendar calendar = new AcademicCalendar(days);
    lock.take(SaveLock.Saved.CALENDAR);
    if (calendar.equals(calendar())) {
      return calendar;
    }
    repository.deleteAll();
    repository.flush();
    calendar
        .days()
        .forEach(
            day -> repository.persist(new NonTeachingDayRow(day.name(), day.first(), day.last())));
    if (changed != null) {
      changed.fire(new SettingsChanged());
    }
    return calendar;
  }
}
