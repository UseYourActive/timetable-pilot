package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.datasets.control.ImportConfig;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.TeacherHoursLimit;
import io.quarkus.runtime.Startup;
import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.List;
import java.util.Optional;

/**
 * The daily-hours limits of R6 (#21) and R20 (#996) from configuration, read and checked at
 * startup: an entry naming a specialty that is not in {@code specialties.csv} stops the server with
 * its name, a limit of the teachers below 1 with the name of its key.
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

    /** The limit of every teacher (R20). */
    @WithDefault("8")
    int teacherLimit();
  }

  private final DailyHoursLimits limits;
  private final TeacherHoursLimit teacherLimit;

  @Inject
  public DailyHours(Config config, ImportConfig importConfig) {
    this(
        DailyHoursLimits.parse(
            config.defaultLimit(),
            config.limits().orElse(List.of()),
            importConfig.settings().specialties().stream().map(SpecialtyInfo::name).toList()),
        new TeacherHoursLimit(config.teacherLimit()));
  }

  private DailyHours(DailyHoursLimits limits, TeacherHoursLimit teacherLimit) {
    this.limits = limits;
    this.teacherLimit = teacherLimit;
  }

  /** Fixed limits of the subgroups and the default for teachers, for tests and tools. */
  public static DailyHours of(DailyHoursLimits limits) {
    return of(limits, TeacherHoursLimit.DEFAULT);
  }

  /** Fixed limits, for tests and tools. */
  public static DailyHours of(DailyHoursLimits limits, TeacherHoursLimit teacherLimit) {
    return new DailyHours(limits, teacherLimit);
  }

  public DailyHoursLimits limits() {
    return limits;
  }

  public TeacherHoursLimit teacherLimit() {
    return teacherLimit;
  }
}
