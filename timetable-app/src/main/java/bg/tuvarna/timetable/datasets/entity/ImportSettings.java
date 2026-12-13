package bg.tuvarna.timetable.datasets.entity;

import java.util.List;
import java.util.Locale;

/**
 * How perfokarta rows become weekly classes.
 *
 * @param subgroupSize expected students per subgroup (the export has no head counts)
 * @param maritimeSpecialties configured maritime specialty names (R4), matched as name prefixes
 * @param maritimeLastWeek last teaching week of maritime specialties (R3)
 */
public record ImportSettings(
    int subgroupSize, List<String> maritimeSpecialties, int maritimeLastWeek) {

  public ImportSettings {
    maritimeSpecialties = List.copyOf(maritimeSpecialties);
  }

  /**
   * True when the specialty is maritime: its name equals a configured name or starts with it
   * followed by a space ("Корабостроене и морска техника" matches "Корабостроене").
   */
  public boolean isMaritime(String specialty) {
    String name = normalize(specialty);
    return maritimeSpecialties.stream()
        .map(ImportSettings::normalize)
        .filter(configured -> !configured.isEmpty())
        .anyMatch(configured -> name.equals(configured) || name.startsWith(configured + " "));
  }

  private static String normalize(String name) {
    return name.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
  }
}
