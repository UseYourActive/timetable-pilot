package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;
import java.util.List;

/** Import settings from configuration (prefix {@code timetable.import}). */
@ConfigMapping(prefix = "timetable.import")
public interface ImportConfig {

  /** Expected students per subgroup. */
  @WithDefault("15")
  int subgroupSize();

  /** Maritime specialty names (R4). */
  List<String> maritimeSpecialties();

  /** Last teaching week of maritime specialties (R3). */
  @WithDefault("10")
  int maritimeLastWeek();

  default ImportSettings settings() {
    return new ImportSettings(subgroupSize(), maritimeSpecialties(), maritimeLastWeek());
  }
}
