package bg.tuvarna.timetable.settings.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.SettingsApi;
import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.settings.control.SettingsStore;
import jakarta.annotation.security.RolesAllowed;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

/** Settings edited in the UI. */
@RolesAllowed({STAFF, ADMIN})
public class SettingsResource implements SettingsApi {

  private final SettingsStore store;

  public SettingsResource(SettingsStore store) {
    this.store = store;
  }

  @Override
  public Settings getSettings() {
    PartTimePeriod period = store.partTimePeriod();
    return new Settings()
        .termStartDate(store.termStart())
        .termStartDefault(store.termStartDefault())
        .partTimeStartDate(period.start())
        .partTimeEndDate(period.end())
        .partTimeHolidays(period.holidays().stream().sorted().toList());
  }

  @Override
  public Settings updateSettings(Settings settings) {
    if (settings.getTermStartDate() == null) {
      throw new IllegalArgumentException("termStartDate е задължителна.");
    }
    LocalDate start = settings.getPartTimeStartDate();
    LocalDate end = settings.getPartTimeEndDate();
    if ((start == null) != (end == null)) {
      throw new IllegalArgumentException("partTimeStartDate и partTimeEndDate се задават заедно.");
    }
    if (start != null && end != null && end.isBefore(start)) {
      throw new IllegalArgumentException(
          "Задочният период завършва преди да започне: " + start + " – " + end);
    }
    store.saveTermStart(settings.getTermStartDate());
    if (start != null && end != null) {
      List<LocalDate> holidays =
          settings.getPartTimeHolidays() == null ? List.of() : settings.getPartTimeHolidays();
      store.savePartTimePeriod(new PartTimePeriod(start, end, Set.copyOf(holidays)));
    }
    return getSettings();
  }
}
