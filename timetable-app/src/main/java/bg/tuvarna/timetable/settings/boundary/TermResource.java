package bg.tuvarna.timetable.settings.boundary;

import bg.tuvarna.timetable.api.TermApi;
import bg.tuvarna.timetable.api.model.Term;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import jakarta.annotation.security.PermitAll;

/**
 * The term start and the named non-teaching days, readable without login (F4, F6, F11): the public
 * page needs them to work out the teaching week of a date. They hold nothing personal; the
 * part-time period stays in the staff-only settings.
 */
@PermitAll
public class TermResource implements TermApi {

  private final SettingsStore settings;
  private final CalendarStore calendar;

  public TermResource(SettingsStore settings, CalendarStore calendar) {
    this.settings = settings;
    this.calendar = calendar;
  }

  @Override
  public Term getTerm() {
    return new Term()
        .termStartDate(settings.termStart())
        .teachingWeeks(WeekSet.TERM_WEEKS)
        .nonTeachingDays(NonTeachingDays.dtos(calendar.calendar().days()));
  }
}
