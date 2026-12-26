package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.datasets.control.ImportConfig;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import io.quarkus.runtime.Startup;
import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.List;
import java.util.Optional;

/**
 * The daily-hours limits of R6 from configuration (#21), read and checked at startup: an entry
 * naming a specialty that is not in {@code specialties.csv} stops the server with its name.
 */
@Startup
@ApplicationScoped
public class DailyHours {

  /** Configuration of the limits (prefix {@code timetable.daily-hours}). */
  @ConfigMapping(prefix = "timetable.daily-hours")
  public interface Config {

    /** The limit of every subgroup that is not listed. */
    @WithDefault("6")
    int defaultLimit();

    /** Programmes with their own limit, each {@code specialty;course;hours}. */
    Optional<List<String>> limits();
  }

  private final DailyHoursLimits limits;

  @Inject
  public DailyHours(Config config, ImportConfig importConfig) {
    this(
        DailyHoursLimits.parse(
            config.defaultLimit(),
            config.limits().orElse(List.of()),
            importConfig.settings().specialties().stream().map(SpecialtyInfo::name).toList()));
  }

  private DailyHours(DailyHoursLimits limits) {
    this.limits = limits;
  }

  /** Fixed limits, for tests and tools. */
  public static DailyHours of(DailyHoursLimits limits) {
    return new DailyHours(limits);
  }

  public DailyHoursLimits limits() {
    return limits;
  }
}
