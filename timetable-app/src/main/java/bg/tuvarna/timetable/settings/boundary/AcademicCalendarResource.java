package bg.tuvarna.timetable.settings.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.AcademicCalendarApi;
import bg.tuvarna.timetable.api.model.NonTeachingDay;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.entity.PublicHolidays;
import jakarta.annotation.security.RolesAllowed;
import java.util.List;

/** The academic calendar (F6): holidays and other non-teaching days, entered by staff. */
@RolesAllowed({STAFF, ADMIN})
public class AcademicCalendarResource implements AcademicCalendarApi {

  private final CalendarStore store;

  public AcademicCalendarResource(CalendarStore store) {
    this.store = store;
  }

  @Override
  public List<NonTeachingDay> listNonTeachingDays() {
    return dtos(store.calendar().days());
  }

  @Override
  public List<NonTeachingDay> replaceNonTeachingDays(List<NonTeachingDay> days) {
    if (days == null) {
      throw new IllegalArgumentException("Липсва списък с неучебни дни.");
    }
    return dtos(
        store
            .replace(
                days.stream()
                    .map(day -> {
                      if (day == null || day.getFirstDay() == null) {
                        throw new IllegalArgumentException("Неучебен ден без дата.");
                      }
                      return bg.tuvarna.timetable.settings.entity.NonTeachingDay.of(
                          day.getName(), day.getFirstDay(), day.getLastDay());
                    })
                    .toList())
            .days());
  }

  @Override
  public List<NonTeachingDay> suggestPublicHolidays(Integer year) {
    if (year == null) {
      throw new IllegalArgumentException("Липсва година.");
    }
    return dtos(PublicHolidays.of(year));
  }

  private static List<NonTeachingDay> dtos(
      List<bg.tuvarna.timetable.settings.entity.NonTeachingDay> days) {
    return days.stream()
        .map(day ->
            new NonTeachingDay()
                .name(day.name())
                .firstDay(day.first())
                .lastDay(day.last().equals(day.first()) ? null : day.last()))
        .toList();
  }
}
