package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.CalendarsApi;
import bg.tuvarna.timetable.api.model.CalendarLink;
import bg.tuvarna.timetable.export.control.CalendarFileStore;
import bg.tuvarna.timetable.export.entity.CalendarFile;
import bg.tuvarna.timetable.planning.control.TimetableService;
import jakarta.ws.rs.NotFoundException;
import java.util.List;
import java.util.UUID;

/**
 * The iCalendar files of the timetables (F12, ticket #40). A calendar's address names its stable
 * key, not a run, and serves the newest published run's file, so a subscription keeps working when
 * a newer timetable is published.
 */
public class CalendarsResource implements CalendarsApi {

  static final String BASE = "/api/calendars/";

  private final TimetableService timetables;
  private final CalendarFileStore calendars;

  public CalendarsResource(TimetableService timetables, CalendarFileStore calendars) {
    this.timetables = timetables;
    this.calendars = calendars;
  }

  @Override
  public List<CalendarLink> listCalendars(UUID timetableId) {
    if (timetables.find(timetableId).isEmpty()) {
      throw new NotFoundException("Няма разпис " + timetableId);
    }
    return calendars.list(timetableId).stream().map(CalendarsResource::link).toList();
  }

  @Override
  public String getCalendar(String calendarKey) {
    return calendars
        .published(calendarKey)
        .map(CalendarFile::content)
        .orElseThrow(() -> new NotFoundException("Няма публикуван календар " + calendarKey));
  }

  static CalendarLink link(CalendarFile file) {
    return new CalendarLink()
        .key(file.key())
        .name(file.name())
        .kind(file.isGroup() ? CalendarLink.KindEnum.GROUP : CalendarLink.KindEnum.TEACHER)
        .url(BASE + file.key());
  }
}
