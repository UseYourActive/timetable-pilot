package bg.tuvarna.timetable.settings.boundary;

import bg.tuvarna.timetable.api.ConstraintsApi;
import bg.tuvarna.timetable.api.model.ConstraintLevel;
import bg.tuvarna.timetable.api.model.ConstraintRule;
import bg.tuvarna.timetable.api.model.ConstraintRule.SolverEnum;
import bg.tuvarna.timetable.exams.control.ExamConstraintWeights;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting;
import bg.tuvarna.timetable.planning.entity.Rule;
import jakarta.annotation.security.PermitAll;
import java.util.ArrayList;
import java.util.List;

/**
 * The planning rules with the level and weight read from {@code timetable.constraints} in the
 * configuration file (F3). Read-only and public, so that the committee can see them without a
 * login.
 */
@PermitAll
public class ConstraintsResource implements ConstraintsApi {

  private final ConstraintWeights weekly;
  private final ExamConstraintWeights exams;

  public ConstraintsResource(ConstraintWeights weekly, ExamConstraintWeights exams) {
    this.weekly = weekly;
    this.exams = exams;
  }

  @Override
  public List<ConstraintRule> listConstraints() {
    ConstraintWeights weeklyDefaults = ConstraintWeights.defaults();
    ExamConstraintWeights examDefaults = ExamConstraintWeights.defaults();
    List<ConstraintRule> rules = new ArrayList<>();
    for (Rule rule : Rule.values()) {
      rules.add(
          rule(
              rule.id(),
              rule.specRule(),
              rule.description(),
              SolverEnum.TIMETABLE,
              weekly.settingOf(rule),
              weeklyDefaults.settingOf(rule)));
    }
    for (ExamRule rule : ExamRule.values()) {
      rules.add(
          rule(
              rule.id(),
              rule.specRule(),
              rule.description(),
              SolverEnum.EXAM,
              exams.settingOf(rule),
              examDefaults.settingOf(rule)));
    }
    return rules;
  }

  private static ConstraintRule rule(
      String id,
      String specRule,
      String description,
      SolverEnum solver,
      Setting setting,
      Setting fallback) {
    return new ConstraintRule()
        .id(id)
        .specRule(specRule)
        .description(description)
        .solver(solver)
        .level(ConstraintLevel.fromValue(setting.level().name()))
        .weight(setting.weight())
        .defaultLevel(ConstraintLevel.fromValue(fallback.level().name()))
        .defaultWeight(fallback.weight());
  }
}
