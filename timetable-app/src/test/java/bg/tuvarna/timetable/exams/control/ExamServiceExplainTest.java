package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting;
import bg.tuvarna.timetable.planning.entity.Rule.Level;
import java.time.Duration;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The explanations of a schedule built by hand, without solving it. */
class ExamServiceExplainTest {

  private static final String TEACHER_A = "Синтетичен Преподавател А";
  private static final LocalDate AWAY = LocalDate.of(2027, 2, 3);

  private final ExamService service = ExamSolveFixtures.service();

  @Test
  void exams_crowded_into_one_room_break_hard_rules() {
    ExamSchedule schedule = service.problem(ExamSolveFixtures.synthetic(), Fixtures.rooms());
    for (Exam exam : schedule.getExams()) {
      if (!exam.isPinned()) {
        exam.place(exam.getCandidateSlots().get(0), exam.getCandidateRooms().get(0), false);
      }
    }

    assertThat(service.explain(schedule)).isNotEmpty().anyMatch(v -> v.hard());
  }

  @Test
  void an_exam_on_a_day_its_teacher_is_away_is_an_ignored_wish() {
    ExamSchedule schedule = service.problem(ExamSolveFixtures.synthetic(), Fixtures.rooms());
    Exam exam =
        schedule.getExams().stream()
            .filter(e -> !e.isPinned() && e.getExaminers().contains(TEACHER_A))
            .filter(e -> e.getCandidateSlots().stream().anyMatch(s -> s.date().equals(AWAY)))
            .findFirst()
            .orElseThrow();
    ExamSlot away =
        exam.getCandidateSlots().stream().filter(s -> s.date().equals(AWAY)).findFirst().get();
    exam.place(away, exam.getCandidateRooms().get(0), false);

    List<IgnoredPreference> ignored = service.ignoredPreferences(schedule);

    assertThat(ignored).isNotEmpty();
  }

  @Test
  void the_levels_and_weights_of_the_office_reach_the_problem() {
    ExamService changed =
        ExamSolveFixtures.service(
            new ExamConstraintWeights(
                Map.of(
                    ExamRule.SPREAD.id(), new Setting(Level.HARD, 7),
                    ExamRule.ROOM_TYPE.id(), new Setting(Level.SOFT, 4),
                    ExamRule.TEACHER_DAILY_LOAD.id(), new Setting(Level.OFF, 1))));

    var overrides =
        changed
            .problem(ExamSolveFixtures.synthetic(), Fixtures.rooms())
            .getConstraintWeightOverrides();

    Map<String, HardSoftScore> expected = new HashMap<>();
    for (ExamRule rule : ExamRule.values()) {
      expected.put(
          rule.id(),
          rule.defaultLevel() == Level.HARD ? HardSoftScore.ONE_HARD : HardSoftScore.ONE_SOFT);
    }
    expected.put(ExamRule.SPREAD.id(), HardSoftScore.ofHard(7));
    expected.put(ExamRule.ROOM_TYPE.id(), HardSoftScore.ofSoft(4));
    expected.put(ExamRule.TEACHER_DAILY_LOAD.id(), HardSoftScore.ZERO);
    assertThat(overrides.getKnownConstraintNames())
        .containsExactlyInAnyOrderElementsOf(expected.keySet());
    assertThat(expected)
        .allSatisfy(
            (id, weight) -> assertThat(overrides.getConstraintWeight(id)).as(id).isEqualTo(weight));
  }

  @Test
  void a_short_solve_returns_a_scored_schedule() {
    ExamSchedule solved =
        service.solve(ExamSolveFixtures.synthetic(), Fixtures.rooms(), Duration.ofSeconds(1));

    assertThat(solved).isNotNull();
    assertThat(solved.getScore()).isNotNull();
  }
}
