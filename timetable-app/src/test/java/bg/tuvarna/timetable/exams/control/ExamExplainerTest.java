package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.exams.control.ExamMother.HALL;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL_2;
import static bg.tuvarna.timetable.exams.control.ExamMother.LAB;
import static bg.tuvarna.timetable.exams.control.ExamMother.exam;
import static bg.tuvarna.timetable.exams.control.ExamMother.fullTime;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;

class ExamExplainerTest {

  private static final SolutionManager<ExamSchedule, HardSoftScore> ANALYSIS =
      SolutionManager.create(ExamSolving.factory(Duration.ofSeconds(1)));

  private static List<ExamViolation> explain(Exam... exams) {
    List<Exam> list = List.of(exams);
    ExamSchedule schedule =
        new ExamSchedule(
            fullTime(4, 1),
            list.stream().map(Exam::assignedSlot).distinct().toList(),
            List.of(HALL, HALL_2, LAB),
            list,
            ExamSolveFixtures.defaultWeights().overrides());
    return ExamExplainer.explain(ANALYSIS.analyze(schedule));
  }

  @Test
  void hard_rules_come_first_with_their_exams() {
    List<ExamViolation> violations =
        explain(exam("A").at(0, 9).build(), exam("B").examiners("T2").at(0, 13).in(HALL_2).build());

    assertThat(violations).isNotEmpty();
    assertThat(violations.getFirst().hard()).isTrue();
    assertThat(violations.stream().map(ExamViolation::rule))
        .contains(ExamRule.GROUP_SAME_DAY, ExamRule.SPREAD);
    int firstSoft =
        violations.indexOf(violations.stream().filter(v -> !v.hard()).findFirst().orElseThrow());
    assertThat(violations.subList(0, firstSoft)).allMatch(ExamViolation::hard);
    assertThat(violations.subList(firstSoft, violations.size())).noneMatch(ExamViolation::hard);
    ExamViolation sameDay =
        violations.stream()
            .filter(v -> v.rule() == ExamRule.GROUP_SAME_DAY)
            .findFirst()
            .orElseThrow();
    assertThat(sameDay.matches()).isEqualTo(1);
    assertThat(sameDay.examples()).singleElement().asString().contains("101 Е", "102 Е", "СИТ");
  }

  @Test
  void equally_bad_examples_are_chosen_and_ordered_by_text() {
    // Four exams of one group on one day: six equal pairs, one more than the examples listed.
    Exam a = exam("A").at(0, 9).build();
    Exam b = exam("B").at(0, 11).build();
    Exam c = exam("C").at(0, 13).build();
    Exam d = exam("D").at(0, 15).build();

    List<ExamViolation> violations = explain(a, b, c, d);

    assertThat(violations.getFirst().matches()).isEqualTo(6);
    assertThat(violations.getFirst().examples()).hasSize(ExamExplainer.MAX_EXAMPLES).isSorted();
    assertThat(violations.getFirst().examples().getLast()).contains("(B)", "(D)");
    assertThat(explain(d, b, a, c)).isEqualTo(violations);
  }

  @Test
  void a_resit_without_groups_is_described_by_its_examiner() {
    Exam resit = exam("R").groups().examiners("доц. Петров").resit().build();
    assertThat(ExamExplainer.describeFact(resit)).contains("[доц. Петров]");
    assertThat(ExamExplainer.describeFact("fact")).isEqualTo("fact");
  }

  @Test
  void a_good_schedule_has_nothing_to_explain() {
    assertThat(
            explain(
                exam("A").at(0, 9).build(),
                exam("B").groups(ExamMother.G2).examiners("T2").at(0, 9).in(HALL_2).build()))
        .isEmpty();
  }
}
