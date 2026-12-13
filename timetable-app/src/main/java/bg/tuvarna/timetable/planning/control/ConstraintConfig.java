package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Rule;
import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithParentName;
import java.util.Map;
import java.util.Optional;

/**
 * Constraint levels and weights from configuration, keyed by {@link Rule} id:
 *
 * <pre>
 * timetable.constraints.student-gaps.level=SOFT
 * timetable.constraints.student-gaps.weight=2
 * </pre>
 */
@ConfigMapping(prefix = "timetable.constraints")
public interface ConstraintConfig {

  @WithParentName
  Map<String, Entry> rules();

  /** One constraint's setting. */
  interface Entry {
    /** HARD, SOFT or OFF; the rule's default level when absent. */
    Optional<Rule.Level> level();

    /** Positive weight; 1 when absent. */
    Optional<Integer> weight();
  }
}
