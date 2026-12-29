package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.exams.control.ExamMother.G2;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL_2;
import static bg.tuvarna.timetable.exams.control.ExamMother.LAB;
import static bg.tuvarna.timetable.exams.control.ExamMother.exam;
import static bg.tuvarna.timetable.exams.control.ExamMother.fullTime;
import static bg.tuvarna.timetable.exams.control.ExamMother.slot;
import static bg.tuvarna.timetable.exams.control.ExamMother.wish;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.ScoreAnalysisFetchPolicy;
import ai.timefold.solver.core.api.solver.SolutionManager;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.ExamViolation;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** Teacher wishes in the score and in the explanation (F9, Q002), with the default weights. */
class PreferenceExplainerTest {

  private static final SolutionManager<ExamSchedule, HardSoftScore> ANALYSIS =
      SolutionManager.create(ExamSolving.factory(Duration.ofSeconds(1)));

  private static final Set<DayOfWeek> MONDAY = Set.of(DayOfWeek.MONDAY);
  private static final Set<DayOfWeek> FRIDAY = Set.of(DayOfWeek.FRIDAY);

  private static ExamSchedule schedule(List<TeacherPreference> wishes, Exam... exams) {
    List<Exam> list = List.of(exams);
    return new ExamSchedule(
        fullTime(4, 1),
        list.stream().flatMap(e -> e.getCandidateSlots().stream()).distinct().sorted().toList(),
        List.of(HALL, HALL_2, LAB),
        list,
        wishes,
        ExamSolveFixtures.defaultWeights().overrides());
  }

  private static HardSoftScore score(ExamSchedule schedule) {
    return ANALYSIS.analyze(schedule, ScoreAnalysisFetchPolicy.FETCH_SHALLOW).score();
  }

  private static List<IgnoredPreference> ignored(ExamSchedule schedule) {
    return ignored(schedule, Set.of());
  }

  private static List<IgnoredPreference> ignored(ExamSchedule schedule, Set<LocalDate> closed) {
    return PreferenceExplainer.explain(
        schedule, closed, s -> ANALYSIS.analyze(s, ScoreAnalysisFetchPolicy.FETCH_SHALLOW));
  }

  @Test
  void preferred_times_raise_and_unwanted_times_lower_the_score() {
    HardSoftScore none = score(schedule(List.of(), exam("A").build()));
    HardSoftScore preferred =
        score(
            schedule(
                List.of(wish("T1", PreferenceKind.PREFERRED, MONDAY, null, null)),
                exam("A").build()));
    HardSoftScore unwanted =
        score(
            schedule(
                List.of(wish("T1", PreferenceKind.UNWANTED, MONDAY, null, null)),
                exam("A").build()));
    HardSoftScore neutral =
        score(
            schedule(
                List.of(wish("T1", PreferenceKind.UNWANTED, FRIDAY, null, null)),
                exam("A").build()));

    assertThat(preferred).isEqualTo(none.add(HardSoftScore.ofSoft(5)));
    assertThat(unwanted).isEqualTo(none.subtract(HardSoftScore.ofSoft(10)));
    assertThat(neutral).isEqualTo(none);
  }

  @Test
  void wishes_never_outweigh_a_hard_rule() {
    ExamSchedule schedule =
        schedule(
            List.of(wish("T1", PreferenceKind.UNWANTED, MONDAY, null, null)), exam("A").build());
    assertThat(score(schedule).hardScore()).isZero();
    ExamConstraintWeights weights = ExamSolveFixtures.defaultWeights();
    assertThat(weights.weightOf(ExamRule.TEACHER_UNWANTED).hardScore()).isZero();
    assertThat(weights.weightOf(ExamRule.TEACHER_PREFERRED).hardScore()).isZero();
  }

  @Test
  void a_wish_of_a_teacher_without_an_exam_changes_no_score_but_is_named() {
    Exam a = exam("A").build();
    HardSoftScore before = score(schedule(List.of(), a));
    ExamSchedule withOthers =
        schedule(List.of(wish("T9", PreferenceKind.UNWANTED, MONDAY, null, null)), a);
    assertThat(score(withOthers)).isEqualTo(before);
    assertThat(ignored(withOthers))
        .singleElement()
        .satisfies(one -> {
          assertThat(one.teacher()).isEqualTo("T9");
          assertThat(one.kind()).isEqualTo(PreferenceKind.UNWANTED);
          assertThat(one.wish()).contains("T9", "MONDAY");
          assertThat(one.exam()).isNull();
          assertThat(one.reason()).isEqualTo(PreferenceExplainer.NO_EXAM);
        });
  }

  @Test
  void a_closed_day_is_never_named_as_the_better_day() {
    // Both wishes would be met on the other day, which has become a non-teaching day (#534).
    Exam a = exam("A").alternatives(slot(4, 9)).build();
    Exam b = exam("B").examiners("T2").groups(G2).in(HALL_2).alternatives(slot(4, 9)).build();
    ExamSchedule schedule =
        schedule(
            List.of(
                wish("T1", PreferenceKind.UNWANTED, MONDAY, null, null),
                wish("T2", PreferenceKind.PREFERRED, FRIDAY, null, null)),
            a,
            b);

    assertThat(ignored(schedule))
        .hasSize(2)
        .allMatch(one -> one.reason().startsWith(PreferenceExplainer.MISSED));
    assertThat(ignored(schedule, Set.of(slot(4, 9).date())))
        .hasSize(2)
        .allMatch(one -> one.reason().equals(PreferenceExplainer.NO_SLOT));
  }

  @Test
  void a_wish_that_conflicts_with_a_hard_rule_is_ignored_and_explained() {
    // B's examiner prefers Monday, but group G1 sits A on Monday: E2 and E3 keep B on Friday.
    Exam a = exam("A").build();
    Exam b = exam("B").examiners("T2").at(4, 9).alternatives(slot(0, 11)).build();
    ExamSchedule schedule =
        schedule(List.of(wish("T2", PreferenceKind.PREFERRED, MONDAY, null, null)), a, b);

    List<IgnoredPreference> ignored = ignored(schedule);

    assertThat(ignored)
        .singleElement()
        .satisfies(one -> {
          assertThat(one.teacher()).isEqualTo("T2");
          assertThat(one.kind()).isEqualTo(PreferenceKind.PREFERRED);
          assertThat(one.wish()).contains("T2", "MONDAY");
          assertThat(one.exam()).contains("B", "15.01.2027");
          assertThat(one.reason()).startsWith(PreferenceExplainer.HARD).contains("E2", "E3");
        });
    assertThat(b.getSlot()).isEqualTo(slot(4, 9));
  }

  @Test
  void an_ignored_unwanted_time_is_in_the_rule_explanation_too() {
    ExamSchedule schedule =
        schedule(
            List.of(wish("T1", PreferenceKind.UNWANTED, MONDAY, null, null)),
            exam("A").pinned().build());

    List<ExamViolation> violations = ExamExplainer.explain(ANALYSIS.analyze(schedule));
    assertThat(violations)
        .singleElement()
        .satisfies(v -> {
          assertThat(v.rule()).isEqualTo(ExamRule.TEACHER_UNWANTED);
          assertThat(v.examples()).singleElement().asString().contains("A", "T1: не желае MONDAY");
        });
    assertThat(ignored(schedule))
        .singleElement()
        .extracting(IgnoredPreference::reason)
        .isEqualTo(PreferenceExplainer.FIXED);
  }

  @Test
  void met_preferences_are_not_listed_as_violations() {
    ExamSchedule schedule =
        schedule(
            List.of(wish("T1", PreferenceKind.PREFERRED, MONDAY, null, null)), exam("A").build());
    assertThat(ExamExplainer.explain(ANALYSIS.analyze(schedule))).isEmpty();
    assertThat(ignored(schedule)).isEmpty();
  }

  @Test
  void a_wish_no_slot_can_meet_says_so() {
    ExamSchedule schedule =
        schedule(
            List.of(wish("T1", PreferenceKind.PREFERRED, Set.of(DayOfWeek.SUNDAY), null, null)),
            exam("A").alternatives(slot(1, 9)).build());
    assertThat(ignored(schedule))
        .singleElement()
        .extracting(IgnoredPreference::reason)
        .isEqualTo(PreferenceExplainer.NO_SLOT);
  }

  @Test
  void a_better_slot_the_solver_missed_is_named() {
    ExamSlot tuesday = slot(1, 9);
    ExamSchedule schedule =
        schedule(
            List.of(wish("T1", PreferenceKind.UNWANTED, MONDAY, null, LocalTime.of(12, 0))),
            exam("A").groups(G2).alternatives(tuesday).build());
    assertThat(ignored(schedule))
        .singleElement()
        .extracting(IgnoredPreference::reason)
        .isEqualTo(PreferenceExplainer.MISSED + tuesday);
  }

  @Test
  void a_softer_rule_that_weighs_more_is_named() {
    // C breaks T1's Tuesday wish; the only other slot breaks T1's Monday-afternoon wish just as
    // much and adds a second exam of T1 that day (E14): the wish loses to E14.
    Exam a = exam("A").build();
    Exam c = exam("C").groups(G2).at(1, 9).alternatives(slot(0, 13)).build();
    ExamSchedule schedule =
        schedule(
            List.of(
                wish("T1", PreferenceKind.UNWANTED, Set.of(DayOfWeek.TUESDAY), null, null),
                wish("T1", PreferenceKind.UNWANTED, MONDAY, LocalTime.of(13, 0), null),
                wish(
                    "T1",
                    PreferenceKind.UNWANTED,
                    MONDAY,
                    LocalTime.of(9, 0),
                    LocalTime.of(10, 0))),
            a,
            c);
    List<IgnoredPreference> ignored = ignored(schedule);
    assertThat(ignored)
        .filteredOn(one -> one.exam().contains("C"))
        .singleElement()
        .extracting(IgnoredPreference::reason)
        .asString()
        .startsWith(PreferenceExplainer.SOFT)
        .contains("E14")
        .doesNotContain("E11");
  }

  @Test
  void a_wish_without_an_exam_comes_after_the_wishes_that_exams_miss() {
    ExamSchedule schedule =
        schedule(
            List.of(
                wish("T9", PreferenceKind.UNAVAILABLE, MONDAY, null, null),
                wish("T1", PreferenceKind.UNWANTED, MONDAY, null, null)),
            exam("A").pinned().build());
    assertThat(ignored(schedule))
        .extracting(IgnoredPreference::reason)
        .containsExactly(PreferenceExplainer.FIXED, PreferenceExplainer.NO_EXAM);
  }

  @Test
  void a_teacher_whose_exam_has_no_slot_yet_still_has_an_exam() {
    Exam unplaced = exam("A").build();
    unplaced.setSlot(null);
    assertThat(
            ignored(
                schedule(
                    List.of(wish("T1", PreferenceKind.UNWANTED, MONDAY, null, null)), unplaced)))
        .isEmpty();
  }
}
