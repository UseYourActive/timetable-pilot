package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;
import java.util.List;
import java.util.Optional;

/** Import settings from configuration (prefix {@code timetable.import}). */
@ConfigMapping(prefix = "timetable.import")
public interface ImportConfig {

  /** Expected students per subgroup (a group is two subgroups). */
  @WithDefault("15")
  int subgroupSize();

  /** Maritime specialty names (R4). */
  List<String> maritimeSpecialties();

  /**
   * Specialties whose courses 3 and 4 take 3-hour classes (R3). The official timetables use them
   * for Корабоводене only.
   */
  @WithDefault("Корабоводене")
  List<String> longClassSpecialties();

  /** Last teaching week of maritime specialties (R3). */
  @WithDefault("10")
  int maritimeLastWeek();

  /** The final bachelor year, which has a shorter term. */
  @WithDefault("4")
  int finalYearCourse();

  /** Last teaching week of the final year. */
  @WithDefault("10")
  int finalYearLastWeek();

  /** A specialty table file replacing the bundled specialties.csv. */
  Optional<String> specialtiesFile();

  /** An every-other-week rules file replacing the bundled biweekly-disciplines.csv. */
  Optional<String> biweeklyFile();

  /** Reads the reference tables and builds the settings. */
  default ImportSettings settings() {
    return new ImportSettings(
        subgroupSize(),
        maritimeSpecialties(),
        maritimeLastWeek(),
        finalYearCourse(),
        finalYearLastWeek(),
        ReferenceTables.specialties(ReferenceTables.read(specialtiesFile(), "specialties.csv")),
        ReferenceTables.biweekly(ReferenceTables.read(biweeklyFile(), "biweekly-disciplines.csv")),
        longClassSpecialties());
  }
}
