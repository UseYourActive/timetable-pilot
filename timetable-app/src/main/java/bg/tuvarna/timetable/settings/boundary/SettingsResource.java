package bg.tuvarna.timetable.settings.boundary;

import bg.tuvarna.timetable.api.SettingsApi;
import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.settings.control.SettingsStore;

/** Settings edited in the UI. */
public class SettingsResource implements SettingsApi {

  private final SettingsStore store;

  public SettingsResource(SettingsStore store) {
    this.store = store;
  }

  @Override
  public Settings getSettings() {
    return new Settings()
        .termStartDate(store.termStart())
        .termStartDefault(store.termStartDefault());
  }

  @Override
  public Settings updateSettings(Settings settings) {
    if (settings.getTermStartDate() == null) {
      throw new IllegalArgumentException("termStartDate е задължителна.");
    }
    store.saveTermStart(settings.getTermStartDate());
    return getSettings();
  }
}
