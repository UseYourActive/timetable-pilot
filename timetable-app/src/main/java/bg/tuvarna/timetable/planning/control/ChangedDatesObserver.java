package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.settings.entity.SettingsChanged;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

/**
 * Has the export files written again when the dates they show change (#543). It observes inside the
 * transaction of the change, so either the change and all events are stored or nothing.
 */
@ApplicationScoped
class ChangedDatesObserver {

  private final TimetableStore timetables;

  ChangedDatesObserver(TimetableStore timetables) {
    this.timetables = timetables;
  }

  void onSettingsChanged(@Observes SettingsChanged event) {
    timetables.announceChangedDates();
  }
}
