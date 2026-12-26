package bg.tuvarna.timetable.settings.control;

import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import java.time.LocalDate;
import java.util.List;

/** Settings without a database, for unit tests of the classes that read them. */
public final class FixedSettings {

  private FixedSettings() {}

  /** Settings whose term starts on the given day and that are never saved. */
  public static SettingsStore startingOn(LocalDate termStart) {
    PartTimePeriod period = defaultPartTimePeriod();
    return new SettingsStore(null, termStart, period.start(), period.end(), List.of()) {
      @Override
      public LocalDate termStart() {
        return termStart;
      }

      @Override
      public PartTimePeriod partTimePeriod() {
        return period;
      }
    };
  }

  /** The period of the official part-time sheets: 31.08 to 19.09.2026, 07.09.2026 free. */
  public static PartTimePeriod defaultPartTimePeriod() {
    return new PartTimePeriod(
        LocalDate.of(2026, 8, 31),
        LocalDate.of(2026, 9, 19),
        java.util.Set.of(LocalDate.of(2026, 9, 7)));
  }
}
