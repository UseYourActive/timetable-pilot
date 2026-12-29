package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.AvailabilitySlot;
import java.util.List;
import java.util.Map;

/** Entered availability without a database, for unit tests of the classes that read it. */
final class FixedAvailability {

  private FixedAvailability() {}

  /** A store that always holds these entries and is never saved. */
  static AvailabilityStore of(Map<String, List<AvailabilitySlot>> entries) {
    return new AvailabilityStore(null, null) {
      @Override
      public Map<String, List<AvailabilitySlot>> all() {
        return entries;
      }
    };
  }

  /** A store without entries. */
  static AvailabilityStore none() {
    return of(Map.of());
  }
}
