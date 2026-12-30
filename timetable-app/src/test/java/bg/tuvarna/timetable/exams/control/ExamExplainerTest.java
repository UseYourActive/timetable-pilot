package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.exams.control.ExamMother.HALL;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL_2;
import static bg.tuvarna.timetable.exams.control.ExamMother.LAB;
import static bg.tuvarna.timetable.exams.control.ExamMother.exam;
import static bg.tuvarna.timetable.exams.control.ExamMother.fullTime;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import ai.timefold.solver.core.api.score.analysis.ScoreAnalysis;
import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamRuleChange;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

class ExamExplainerTest {

  private static final SolutionManager<ExamSchedule, HardSoftScore> ANALYSIS =
      SolutionManager.create(ExamSolving.factory(Duration.ofSeconds(1)));

  private static List<ExamViolation> explain(Exam... exams) {
    return ExamExplainer.explain(analyze(List.of(), exams));
  }

  private static ScoreAnalysis<HardSoftScore> analyze(
      List<TeacherPreference> wishes, Exam... exams) {
    List<Exam> list = List.of(exams);
    return ANALYSIS.analyze(
        new ExamSchedule(
            fullTime(4, 1),
            list.stream().map(Exam::assignedSlot).distinct().toList(),
            List.of(HALL, HALL_2, LAB),
            list,
            wishes,
            ExamSolveFixtures.defaultWeights().overrides()));
  }

  @Test
  void changes_list_the_rules_that_get_worse_first_and_then_the_better_ones() {
    // B leaves the room it shares with C (E5 better) for the day of A, an exam of its group (E2).
    Exam a = exam("A").at(0, 9).build();
    Exam c = exam("C").groups(ExamMother.G2).examiners("T3").at(8, 9).in(HALL_2).build();
    Exam b = exam("B").examiners("T2").at(8, 9).in(HALL_2).build();
    Exam moved = exam("B").examiners("T2").at(0, 13).in(HALL_2).build();

    List<ExamRuleChange> changes =
        ExamExplainer.changes(analyze(List.of(), a, b, c), analyze(List.of(), a, moved, c));

    assertThat(changes)
        .extracting(ExamRuleChange::rule)
        .containsExactly(
            ExamRule.GROUP_SAME_DAY,
            ExamRule.MIN_DAYS_BETWEEN,
            ExamRule.SPREAD,
            ExamRule.ROOM_CONFLICT);
    ExamRuleChange sameDay = changes.getFirst();
    assertThat(sameDay.worse()).isTrue();
    assertThat(sameDay.hard()).isTrue();
    assertThat(sameDay.reward()).isFalse();
    assertThat(sameDay.matchesBefore()).isZero();
    assertThat(sameDay.matches()).isEqualTo(1);
    assertThat(sameDay.scoreBefore()).isEqualTo("0");
    assertThat(sameDay.score()).isEqualTo("-1hard");
    assertThat(sameDay.examples()).singleElement().asString().contains("(A)", "(B)");
    assertThat(changes.get(2).hard()).isFalse();
    ExamRuleChange room = changes.getLast();
    assertThat(room.worse()).isFalse();
    assertThat(room.hard()).isTrue();
    assertThat(room.matchesBefore()).isEqualTo(1);
    assertThat(room.matches()).isZero();
    assertThat(room.examples()).isEmpty();
  }

  @Test
  void a_preferred_time_that_is_left_counts_as_a_reward_that_gets_worse() {
    List<TeacherPreference> wishes =
        List.of(
            ExamMother.wish("T1", PreferenceKind.PREFERRED, Set.of(DayOfWeek.MONDAY), null, null));
    ScoreAnalysis<HardSoftScore> met = analyze(wishes, exam("A").at(0, 9).build());
    ScoreAnalysis<HardSoftScore> missed = analyze(wishes, exam("A").at(1, 9).build());

    assertThat(ExamExplainer.changes(met, missed))
        .singleElement()
        .satisfies(change -> {
          assertThat(change.rule()).isEqualTo(ExamRule.TEACHER_PREFERRED);
          assertThat(change.reward()).isTrue();
          assertThat(change.worse()).isTrue();
          assertThat(change.hard()).isFalse();
          assertThat(change.matchesBefore()).isEqualTo(1);
          assertThat(change.matches()).isZero();
        });
    assertThat(ExamExplainer.changes(missed, met))
        .singleElement()
        .satisfies(change -> {
          assertThat(change.worse()).isFalse();
          assertThat(change.reward()).isTrue();
        });
    assertThat(ExamExplainer.changes(met, met)).isEmpty();
  }

  @Test
  void a_met_wish_comes_after_all_violations_and_the_entries_add_up_to_the_score() {
    List<TeacherPreference> wishes =
        List.of(
            ExamMother.wish("T1", PreferenceKind.PREFERRED, Set.of(DayOfWeek.MONDAY), null, null));
    ScoreAnalysis<HardSoftScore> analysis =
        analyze(
            wishes,
            exam("A").at(0, 9).build(),
            exam("B").examiners("T2").at(0, 13).in(HALL_2).build());

    List<ExamViolation> entries = ExamExplainer.explain(analysis);

    assertThat(entries).hasSizeGreaterThan(1);
    assertThat(entries.getLast().rule()).isEqualTo(ExamRule.TEACHER_PREFERRED);
    assertThat(entries.getLast().reward()).isTrue();
    assertThat(entries.subList(0, entries.size() - 1)).noneMatch(ExamViolation::reward);
    HardSoftScore sum =
        analysis.constraintAnalyses().stream()
            .filter(one ->
                entries.stream()
                    .anyMatch(entry ->
                        entry.rule().id().equals(one.constraintRef().constraintName())
                            && entry.score().equals(one.score().toShortString())))
            .map(one -> one.score())
            .reduce(HardSoftScore.ZERO, HardSoftScore::add);
    assertThat(sum).isEqualTo(analysis.score());
  }

  @Test
  void a_weekly_class_is_described_with_room_date_hours_and_discipline() {
    Exam exam = exam("A").at(0, 9).build();
    ExamSchedule schedule =
        new ExamSchedule(
            fullTime(4, 1),
            List.of(exam.assignedSlot()),
            List.of(HALL, HALL_2, LAB),
            List.of(exam),
            ExamSolveFixtures.defaultWeights().overrides());
    schedule.setWeeklyClasses(
        List.of(ExamMother.weekly(0, LocalTime.of(9, 15), LocalTime.of(11, 0), HALL, "T1")));

    List<ExamViolation> violations = ExamExplainer.explain(ANALYSIS.analyze(schedule));

    assertThat(violations)
        .extracting(ExamViolation::rule, ExamViolation::score)
        .containsExactly(
            tuple(ExamRule.ROOM_WEEKLY_CLASS, "-6hard"),
            tuple(ExamRule.TEACHER_WEEKLY_CLASS, "-20soft"));
    assertThat(violations)
        .allSatisfy(violation ->
            assertThat(violation.examples())
                .singleElement()
                .asString()
                .startsWith("Дисциплина A (A) – 11.01.2027 09:00, 101 Е")
                .endsWith(
                    " ↔ занятие л. Бази данни – 11.01.2027 г. 09:15–11:00, 101 Е [РОСЕН РАДКОВ]"));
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
