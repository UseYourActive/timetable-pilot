package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.planning.entity.Rule;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

/** The level and weight of every constraint, as Timefold weight overrides. */
@ApplicationScoped
public class ConstraintWeights {

  /**
   * A constraint's setting.
   *
   * @param level HARD, SOFT or OFF
   * @param weight positive weight
   */
  public record Setting(Rule.Level level, int weight) {
    public Setting {
      if (weight < 1) {
        throw new IllegalArgumentException("Constraint weight must be positive: " + weight);
      }
    }
  }

  /** Ids of the exam solver's rules start with this; they are not weekly rules. */
  public static final String EXAM_PREFIX = "exam-";

  private final Map<Rule, Setting> settings = new EnumMap<>(Rule.class);

  @Inject
  public ConstraintWeights(ConstraintConfig config) {
    this(fromConfig(config));
  }

  /**
   * @param overrides settings by rule id; rules not listed keep their default level, weight 1
   * @throws IllegalArgumentException for an unknown rule id
   */
  public ConstraintWeights(Map<String, Setting> overrides) {
    for (Rule rule : Rule.values()) {
      settings.put(rule, new Setting(rule.defaultLevel(), 1));
    }
    overrides.forEach((id, setting) ->
        settings.put(
            Rule.byId(id)
                .orElseThrow(() -> new IllegalArgumentException("Unknown constraint " + id)),
            setting));
  }

  /** Every rule at its default level and weight 1. */
  public static ConstraintWeights defaults() {
    return new ConstraintWeights(Map.of());
  }

  public Setting settingOf(Rule rule) {
    return Objects.requireNonNull(settings.get(rule));
  }

  /** The weight of one match of the rule. */
  public HardSoftScore weightOf(Rule rule) {
    Setting setting = settingOf(rule);
    return switch (setting.level()) {
      case HARD -> HardSoftScore.ofHard(setting.weight());
      case SOFT -> HardSoftScore.ofSoft(setting.weight());
      case OFF -> HardSoftScore.ZERO;
    };
  }

  /** Overrides for every rule; a zero weight switches a rule off. */
  public ConstraintWeightOverrides<HardSoftScore> overrides() {
    Map<String, HardSoftScore> weights = new LinkedHashMap<>();
    for (Rule rule : Rule.values()) {
      weights.put(rule.id(), weightOf(rule));
    }
    return ConstraintWeightOverrides.of(weights);
  }

  private static Map<String, Setting> fromConfig(ConstraintConfig config) {
    Map<String, Setting> overrides = new LinkedHashMap<>();
    config
        .rules()
        .forEach((id, entry) -> {
          if (id.startsWith(EXAM_PREFIX)) {
            return; // exam rules, read by ExamConstraintWeights (ADR 0012)
          }
          Rule rule =
              Rule.byId(id)
                  .orElseThrow(() -> new IllegalArgumentException("Unknown constraint " + id));
          overrides.put(
              id, new Setting(entry.level().orElse(rule.defaultLevel()), entry.weight().orElse(1)));
        });
    return overrides;
  }
}
