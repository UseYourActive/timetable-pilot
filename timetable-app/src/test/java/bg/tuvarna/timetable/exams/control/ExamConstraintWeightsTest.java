package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.planning.control.ConstraintConfig;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting;
import bg.tuvarna.timetable.planning.entity.Rule.Level;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class ExamConstraintWeightsTest {

  @Test
  void defaults_follow_the_spec_levels() {
    ExamConstraintWeights weights = ExamConstraintWeights.defaults();
    assertThat(weights.weightOf(ExamRule.MIN_DAYS_BETWEEN)).isEqualTo(HardSoftScore.ONE_HARD);
    assertThat(weights.weightOf(ExamRule.RESIT_AFTER_REGULAR)).isEqualTo(HardSoftScore.ONE_HARD);
    assertThat(weights.weightOf(ExamRule.SPREAD)).isEqualTo(HardSoftScore.ONE_SOFT);
  }

  @Test
  void level_off_switches_the_rule_off() {
    ExamConstraintWeights weights =
        new ExamConstraintWeights(Map.of("exam-min-days-between", new Setting(Level.OFF, 1)));
    assertThat(weights.weightOf(ExamRule.MIN_DAYS_BETWEEN)).isEqualTo(HardSoftScore.ZERO);
    assertThat(weights.overrides().getConstraintWeight("exam-min-days-between"))
        .isEqualTo(HardSoftScore.ZERO);
  }

  @Test
  void unknown_exam_rule_is_rejected() {
    assertThatThrownBy(
            () -> new ExamConstraintWeights(Map.of("exam-nothing", new Setting(Level.HARD, 1))))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void weekly_weights_leave_exam_rules_out() {
    assertThat(ConstraintWeights.defaults().overrides().getKnownConstraintNames())
        .noneMatch(name -> name.startsWith(ConstraintWeights.EXAM_PREFIX));
  }

  @Test
  void configuration_sets_exam_rules_and_leaves_weekly_ones_out() {
    ConstraintConfig config =
        () ->
            Map.of(
                "exam-spread", entry(Optional.empty(), Optional.of(4)),
                "exam-room-type", entry(Optional.of(Level.SOFT), Optional.empty()),
                "teacher-gaps", entry(Optional.of(Level.OFF), Optional.of(9)));

    ExamConstraintWeights weights = new ExamConstraintWeights(config);

    assertThat(weights.weightOf(ExamRule.SPREAD)).isEqualTo(HardSoftScore.ofSoft(4));
    assertThat(weights.weightOf(ExamRule.ROOM_TYPE)).isEqualTo(HardSoftScore.ofSoft(1));
    assertThat(weights.weightOf(ExamRule.ROOM_CONFLICT)).isEqualTo(HardSoftScore.ONE_HARD);
    ConstraintConfig unknown =
        () -> Map.of("exam-nothing", entry(Optional.empty(), Optional.empty()));
    assertThatThrownBy(() -> new ExamConstraintWeights(unknown))
        .isInstanceOf(IllegalArgumentException.class);
  }

  private static ConstraintConfig.Entry entry(Optional<Level> level, Optional<Integer> weight) {
    return new ConstraintConfig.Entry() {
      @Override
      public Optional<Level> level() {
        return level;
      }

      @Override
      public Optional<Integer> weight() {
        return weight;
      }
    };
  }
}
