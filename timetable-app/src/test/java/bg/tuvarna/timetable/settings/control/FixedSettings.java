package bg.tuvarna.timetable.settings.control;

import java.time.LocalDate;

/** Settings without a database, for unit tests of the classes that read them. */
public final class FixedSettings {

  private FixedSettings() {}

  /** Settings whose term starts on the given day and that are never saved. */
  public static SettingsStore startingOn(LocalDate termStart) {
    return new SettingsStore(null, termStart) {
      @Override
      public LocalDate termStart() {
        return termStart;
      }
    };
  }
}
