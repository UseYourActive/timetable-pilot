package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.CalendarsApi;
import bg.tuvarna.timetable.api.model.CalendarLink;
import bg.tuvarna.timetable.export.control.CalendarFileStore;
import bg.tuvarna.timetable.export.entity.CalendarFile;
import bg.tuvarna.timetable.planning.control.TimetableService;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.annotation.security.PermitAll;
import jakarta.ws.rs.NotFoundException;
import java.util.List;
import java.util.UUID;

/**
 * The iCalendar files of the timetables (F12, ticket #40). A calendar's address names its stable
 * key, not a run, and serves the newest published run's file, so a subscription keeps working when
 * a newer timetable is published.
 *
 * <p>Access (Q004): the list follows the timetable, so without login only a published one shows its
 * calendars. The file itself is public, because calendar apps subscribe without a token, and only a
 * published run's file is ever served.
 */
public class CalendarsResource implements CalendarsApi {

  static final String BASE = "/api/calendars/";

  private final TimetableService timetables;
  private final CalendarFileStore calendars;
  private final SecurityIdentity identity;

  public CalendarsResource(
      TimetableService timetables, CalendarFileStore calendars, SecurityIdentity identity) {
    this.timetables = timetables;
    this.calendars = calendars;
    this.identity = identity;
  }

  @Override
  @PermitAll
  public List<CalendarLink> listCalendars(UUID timetableId) {
    TimetablesResource.visible(timetables, identity, timetableId);
    return calendars.list(timetableId).stream().map(CalendarsResource::link).toList();
  }

  @Override
  @PermitAll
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
