package bg.tuvarna.timetable.settings.control;

import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.util.List;

/**
 * The academic calendar (F6), stored in Postgres: the one list of non-teaching days that part-time
 * planning, exams and calendar files read.
 */
@ApplicationScoped
public class CalendarStore {

  private final NonTeachingDayRepository repository;

  public CalendarStore(NonTeachingDayRepository repository) {
    this.repository = repository;
  }

  /** The stored calendar. */
  @Transactional
  public AcademicCalendar calendar() {
    return new AcademicCalendar(
        repository.listAll().stream()
            .map(row -> new NonTeachingDay(row.name, row.firstDay, row.lastDay))
            .toList());
  }

  /** Replaces the whole list; refuses reversed and overlapping ranges and leaves the old list. */
  @Transactional
  public AcademicCalendar replace(List<NonTeachingDay> days) {
    AcademicCalendar calendar = new AcademicCalendar(days);
    repository.deleteAll();
    repository.flush();
    calendar
        .days()
        .forEach(
            day -> repository.persist(new NonTeachingDayRow(day.name(), day.first(), day.last())));
    return calendar;
  }
}
