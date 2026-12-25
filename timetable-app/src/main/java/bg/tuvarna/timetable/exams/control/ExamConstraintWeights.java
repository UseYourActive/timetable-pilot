package bg.tuvarna.timetable.exams.control;

import ai.timefold.solver.core.api.domain.solution.ConstraintWeightOverrides;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.planning.control.ConstraintConfig;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

/**
 * The level and weight of every exam rule, from the same {@code timetable.constraints.<id>} keys as
 * the weekly rules (ADR 0012, F3).
 */
@ApplicationScoped
public class ExamConstraintWeights {

  private final Map<ExamRule, Setting> settings = new EnumMap<>(ExamRule.class);

  @Inject
  public ExamConstraintWeights(ConstraintConfig config) {
    this(fromConfig(config));
  }

  /**
   * @param overrides settings by rule id; rules not listed keep their default level, weight 1
   * @throws IllegalArgumentException for an unknown exam rule id
   */
  public ExamConstraintWeights(Map<String, Setting> overrides) {
    for (ExamRule rule : ExamRule.values()) {
      settings.put(rule, new Setting(rule.defaultLevel(), 1));
    }
    overrides.forEach((id, setting) -> settings.put(rule(id), setting));
  }

  /** Every rule at its default level and weight 1. */
  public static ExamConstraintWeights defaults() {
    return new ExamConstraintWeights(Map.of());
  }

  public Setting settingOf(ExamRule rule) {
    return Objects.requireNonNull(settings.get(rule));
  }

  /** The weight of one match of the rule. */
  public HardSoftScore weightOf(ExamRule rule) {
    Setting setting = settingOf(rule);
    return switch (setting.level()) {
      case HARD -> HardSoftScore.ofHard(setting.weight());
      case SOFT -> HardSoftScore.ofSoft(setting.weight());
      case OFF -> HardSoftScore.ZERO;
    };
  }

  /** Overrides for every exam rule; a zero weight switches a rule off. */
  public ConstraintWeightOverrides<HardSoftScore> overrides() {
    Map<String, HardSoftScore> weights = new LinkedHashMap<>();
    for (ExamRule rule : ExamRule.values()) {
      weights.put(rule.id(), weightOf(rule));
    }
    return ConstraintWeightOverrides.of(weights);
  }

  private static ExamRule rule(String id) {
    return ExamRule.byId(id)
        .orElseThrow(() -> new IllegalArgumentException("Unknown exam constraint " + id));
  }

  private static Map<String, Setting> fromConfig(ConstraintConfig config) {
    Map<String, Setting> overrides = new LinkedHashMap<>();
    config
        .rules()
        .forEach((id, entry) -> {
          if (id.startsWith(ConstraintWeights.EXAM_PREFIX)) {
            ExamRule rule = rule(id);
            overrides.put(
                id,
                new Setting(entry.level().orElse(rule.defaultLevel()), entry.weight().orElse(1)));
          }
        });
    return overrides;
  }
}
