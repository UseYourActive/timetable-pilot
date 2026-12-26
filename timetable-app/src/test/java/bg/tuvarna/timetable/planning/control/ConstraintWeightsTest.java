package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.planning.entity.Rule;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class ConstraintWeightsTest {

  @Test
  void defaults_are_hard_except_r7_r8_and_r13() {
    ConstraintWeights weights = ConstraintWeights.defaults();
    assertThat(weights.weightOf(Rule.ROOM_CONFLICT)).isEqualTo(HardSoftScore.ONE_HARD);
    assertThat(weights.weightOf(Rule.STUDENT_GAPS)).isEqualTo(HardSoftScore.ONE_SOFT);
    // R7 is a strong preference, not a must
    assertThat(weights.weightOf(Rule.LECTURES_ONLY_DAY)).isEqualTo(HardSoftScore.ONE_SOFT);
    assertThat(weights.weightOf(Rule.SPORT_LAST)).isEqualTo(HardSoftScore.ONE_SOFT);
    assertThat(weights.weightOf(Rule.STUDENT_GROUP_CONFLICT)).isEqualTo(HardSoftScore.ONE_HARD);
    assertThat(weights.overrides().getKnownConstraintNames()).hasSize(Rule.values().length);
  }

  @Test
  void a_rule_can_be_reweighted_softened_or_switched_off() {
    ConstraintWeights weights =
        new ConstraintWeights(
            Map.of(
                "student-gaps", new ConstraintWeights.Setting(Rule.Level.SOFT, 3),
                "lectures-only-day", new ConstraintWeights.Setting(Rule.Level.SOFT, 5),
                "sport-last", new ConstraintWeights.Setting(Rule.Level.OFF, 1)));
    assertThat(weights.weightOf(Rule.STUDENT_GAPS)).isEqualTo(HardSoftScore.ofSoft(3));
    assertThat(weights.weightOf(Rule.LECTURES_ONLY_DAY)).isEqualTo(HardSoftScore.ofSoft(5));
    assertThat(weights.weightOf(Rule.SPORT_LAST)).isEqualTo(HardSoftScore.ZERO);
    assertThat(weights.overrides().getConstraintWeight("student-gaps"))
        .isEqualTo(HardSoftScore.ofSoft(3));
    assertThat(weights.settingOf(Rule.SPORT_LAST).level()).isEqualTo(Rule.Level.OFF);
  }

  @Test
  void teacher_availability_is_hard_and_wishes_soft_and_both_configurable() {
    ConstraintWeights defaults = ConstraintWeights.defaults();
    assertThat(defaults.weightOf(Rule.TEACHER_UNAVAILABLE)).isEqualTo(HardSoftScore.ONE_HARD);
    assertThat(defaults.weightOf(Rule.TEACHER_PREFERENCE)).isEqualTo(HardSoftScore.ONE_SOFT);
    ConstraintConfig config =
        () ->
            Map.of(
                "teacher-unavailable", entry(Optional.of(Rule.Level.SOFT), Optional.of(50)),
                "teacher-preference", entry(Optional.of(Rule.Level.SOFT), Optional.of(7)));
    ConstraintWeights weights = new ConstraintWeights(config);
    assertThat(weights.weightOf(Rule.TEACHER_UNAVAILABLE)).isEqualTo(HardSoftScore.ofSoft(50));
    assertThat(weights.weightOf(Rule.TEACHER_PREFERENCE)).isEqualTo(HardSoftScore.ofSoft(7));
    ConstraintConfig off =
        () -> Map.of("teacher-preference", entry(Optional.of(Rule.Level.OFF), Optional.empty()));
    assertThat(new ConstraintWeights(off).weightOf(Rule.TEACHER_PREFERENCE))
        .isEqualTo(HardSoftScore.ZERO);
  }

  @Test
  void unknown_rules_and_non_positive_weights_are_rejected() {
    assertThatThrownBy(() ->
            new ConstraintWeights(
                Map.of("nope", new ConstraintWeights.Setting(Rule.Level.HARD, 1))))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ConstraintWeights.Setting(Rule.Level.HARD, 0))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void configuration_maps_to_settings() {
    ConstraintConfig config =
        () ->
            Map.of(
                "teacher-gaps", entry(Optional.empty(), Optional.of(4)),
                "room-type", entry(Optional.of(Rule.Level.SOFT), Optional.empty()));
    ConstraintWeights weights = new ConstraintWeights(config);
    assertThat(weights.weightOf(Rule.TEACHER_GAPS)).isEqualTo(HardSoftScore.ofSoft(4));
    assertThat(weights.weightOf(Rule.ROOM_TYPE)).isEqualTo(HardSoftScore.ofSoft(1));
    ConstraintConfig unknown = () -> Map.of("nope", entry(Optional.empty(), Optional.empty()));
    assertThatThrownBy(() -> new ConstraintWeights(unknown))
        .isInstanceOf(IllegalArgumentException.class);
  }

  private static ConstraintConfig.Entry entry(
      Optional<Rule.Level> level, Optional<Integer> weight) {
    return new ConstraintConfig.Entry() {
      @Override
      public Optional<Rule.Level> level() {
        return level;
      }

      @Override
      public Optional<Integer> weight() {
        return weight;
      }
    };
  }
}
