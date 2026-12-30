package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.exams.control.ExamMother.G1;
import static bg.tuvarna.timetable.exams.control.ExamMother.G1A;
import static bg.tuvarna.timetable.exams.control.ExamMother.G1B;
import static bg.tuvarna.timetable.exams.control.ExamMother.G2;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL_2;
import static bg.tuvarna.timetable.exams.control.ExamMother.LAB;
import static bg.tuvarna.timetable.exams.control.ExamMother.exam;
import static bg.tuvarna.timetable.exams.control.ExamMother.fullTime;
import static bg.tuvarna.timetable.exams.control.ExamMother.weekly;
import static bg.tuvarna.timetable.exams.control.ExamMother.wish;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.test.api.score.stream.ConstraintVerifier;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;
import bg.tuvarna.timetable.planning.control.ConstraintWeights.Setting;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.Rule.Level;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import java.util.function.BiFunction;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/** ConstraintVerifier tests of the exam rules: broken, exactly at the limit, and fine. */
class ExamRulesTest {

  private final ConstraintVerifier<ExamConstraintProvider, ExamSchedule> verifier =
      ConstraintVerifier.build(new ExamConstraintProvider(), ExamSchedule.class, Exam.class);

  private static final ExamSession FULL_TIME = fullTime(4, 1);

  static BiFunction<ExamConstraintProvider, ConstraintFactory, Constraint> rule(ExamRule rule) {
    return (provider, factory) ->
        provider.constraints().stream()
            .filter(constraint -> constraint.id().equals(rule.id()))
            .findFirst()
            .orElseThrow(() -> new AssertionError("No constraint for " + rule.id()))
            .define(factory);
  }

  @Nested
  class E2_GroupSameDay {
    @Test
    void two_exams_of_a_group_on_one_day_penalize_one() {
      verifier
          .verifyThat(rule(ExamRule.GROUP_SAME_DAY))
          .given(exam("a").at(0, 9).build(), exam("b").at(0, 13).in(HALL_2).build())
          .penalizesBy(1);
    }

    @Test
    void whole_group_and_its_subgroup_share_students() {
      verifier
          .verifyThat(rule(ExamRule.GROUP_SAME_DAY))
          .given(exam("a").groups(G1).build(), exam("b").groups(G1A).at(0, 13).build())
          .penalizesBy(1);
    }

    @Test
    void different_subgroups_and_groups_and_days_are_fine() {
      verifier
          .verifyThat(rule(ExamRule.GROUP_SAME_DAY))
          .given(
              exam("a").groups(G1A).build(),
              exam("b").groups(G1B).at(0, 13).build(),
              exam("c").groups(G2).build(),
              exam("d").groups(G1A).at(1, 9).build())
          .penalizesBy(0);
    }

    @Test
    void rooms_of_one_sitting_are_one_exam() {
      verifier
          .verifyThat(rule(ExamRule.GROUP_SAME_DAY))
          .given(
              exam("a1").groups(G1A).sitting("a").build(),
              exam("a2").groups(G1).sitting("a").in(HALL_2).build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E3_MinDaysBetween {
    @Test
    void monday_and_thursday_full_time_miss_one_day() {
      verifier
          .verifyThat(rule(ExamRule.MIN_DAYS_BETWEEN))
          .given(FULL_TIME, exam("a").at(0, 9).build(), exam("b").at(3, 9).build())
          .penalizesBy(1);
    }

    @Test
    void exactly_the_minimum_gap_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.MIN_DAYS_BETWEEN))
          .given(FULL_TIME, exam("a").at(0, 9).build(), exam("b").at(4, 9).build())
          .penalizesBy(0);
    }

    @Test
    void same_day_misses_every_day() {
      verifier
          .verifyThat(rule(ExamRule.MIN_DAYS_BETWEEN))
          .given(FULL_TIME, exam("a").at(0, 9).build(), exam("b").at(0, 13).build())
          .penalizesBy(4);
    }

    @Test
    void part_time_session_uses_its_own_gap() {
      ExamSession partTime =
          new ExamSession(
              ExamKind.REGULAR,
              StudyForm.PART_TIME,
              ExamMother.MONDAY,
              ExamMother.MONDAY.plusDays(20),
              3,
              1);
      verifier
          .verifyThat(rule(ExamRule.MIN_DAYS_BETWEEN))
          .given(partTime, exam("a").at(0, 9).build(), exam("b").at(3, 9).build())
          .penalizesBy(0);
      verifier
          .verifyThat(rule(ExamRule.MIN_DAYS_BETWEEN))
          .given(partTime, exam("a").at(0, 9).build(), exam("b").at(2, 9).build())
          .penalizesBy(1);
    }

    @Test
    void a_resit_uses_the_resit_gap() {
      verifier
          .verifyThat(rule(ExamRule.MIN_DAYS_BETWEEN))
          .given(FULL_TIME, exam("a").at(0, 9).build(), exam("b").resit().at(1, 9).build())
          .penalizesBy(0);
    }

    @Test
    void other_groups_are_not_counted() {
      verifier
          .verifyThat(rule(ExamRule.MIN_DAYS_BETWEEN))
          .given(FULL_TIME, exam("a").groups(G1).build(), exam("b").groups(G2).at(1, 9).build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E4_TeacherConflict {
    @Test
    void overlapping_exams_of_one_examiner_penalize_the_quarter_hours() {
      // 09:00-10:45 and 10:00-11:45 overlap 45 minutes.
      verifier
          .verifyThat(rule(ExamRule.TEACHER_CONFLICT))
          .given(
              exam("a").groups(G1).at(0, 9).build(),
              exam("b").groups(G2).at(0, 10).in(HALL_2).build())
          .penalizesBy(3);
    }

    @Test
    void back_to_back_exams_are_fine() {
      // 09:00-10:45 then 11:00.
      verifier
          .verifyThat(rule(ExamRule.TEACHER_CONFLICT))
          .given(exam("a").groups(G1).at(0, 9).build(), exam("b").groups(G2).at(0, 11).build())
          .penalizesBy(0);
    }

    @Test
    void different_examiners_are_fine() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_CONFLICT))
          .given(exam("a").groups(G1).build(), exam("b").groups(G2).examiners("T2").build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E5_RoomConflict {
    @Test
    void same_room_same_time_penalizes() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_CONFLICT))
          .given(exam("a").groups(G1).build(), exam("b").groups(G2).examiners("T2").build())
          .penalizesBy(7);
    }

    @Test
    void next_slot_in_the_same_room_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_CONFLICT))
          .given(
              exam("a").groups(G1).build(), exam("b").groups(G2).examiners("T2").at(0, 11).build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E6_RoomCapacity {
    @Test
    void missing_seats_are_the_penalty() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_CAPACITY))
          .given(exam("a").students(120).build())
          .penalizesBy(20);
    }

    @Test
    void a_full_room_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_CAPACITY))
          .given(exam("a").students(100).build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E7_RoomType {
    @Test
    void wrong_type_penalizes() {
      verifier.verifyThat(rule(ExamRule.ROOM_TYPE)).given(exam("a").in(LAB).build()).penalizesBy(1);
    }

    @Test
    void room_outside_the_list_penalizes() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_TYPE))
          .given(exam("a").allowed(HALL_2.id()).in(HALL).build())
          .penalizesBy(1);
    }

    @Test
    void any_type_and_listed_room_are_fine() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_TYPE))
          .given(
              exam("a").type(null).in(LAB).build(),
              exam("b").type(RoomType.LECTURE_HALL).allowed(HALL.id()).in(HALL).build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E9_SittingsTogether {
    @Test
    void parts_at_different_times_penalize() {
      verifier
          .verifyThat(rule(ExamRule.SITTINGS_TOGETHER))
          .given(
              exam("a1").sitting("a").build(), exam("a2").sitting("a").at(0, 11).in(HALL_2).build())
          .penalizesBy(1);
    }

    @Test
    void parts_in_one_room_penalize() {
      verifier
          .verifyThat(rule(ExamRule.SITTINGS_TOGETHER))
          .given(exam("a1").sitting("a").build(), exam("a2").sitting("a").build())
          .penalizesBy(1);
    }

    @Test
    void parts_together_in_two_rooms_are_fine() {
      verifier
          .verifyThat(rule(ExamRule.SITTINGS_TOGETHER))
          .given(exam("a1").sitting("a").build(), exam("a2").sitting("a").in(HALL_2).build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E16_ResitAfterRegular {
    @Test
    void resit_before_its_regular_exam_is_a_hard_violation() {
      verifier
          .verifyThat(rule(ExamRule.RESIT_AFTER_REGULAR))
          .given(exam("a").at(5, 9).build(), exam("a-resit").resitOf("a").at(3, 9).build())
          .penalizesBy(3);
    }

    @Test
    void resit_on_the_same_day_penalizes_one() {
      verifier
          .verifyThat(rule(ExamRule.RESIT_AFTER_REGULAR))
          .given(exam("a").at(5, 9).build(), exam("a-resit").resitOf("a").at(5, 13).build())
          .penalizesBy(1);
    }

    @Test
    void resit_the_next_day_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.RESIT_AFTER_REGULAR))
          .given(exam("a").at(5, 9).build(), exam("a-resit").resitOf("a").at(6, 9).build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E13_Spread {
    @Test
    void the_minimum_gap_still_misses_two_days() {
      verifier
          .verifyThat(rule(ExamRule.SPREAD))
          .given(FULL_TIME, exam("a").at(0, 9).build(), exam("b").at(4, 9).build())
          .penalizesBy(2);
    }

    @Test
    void two_days_more_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.SPREAD))
          .given(FULL_TIME, exam("a").at(0, 9).build(), exam("b").at(6, 9).build())
          .penalizesBy(0);
    }
  }

  @Nested
  class E14_TeacherDailyLoad {
    @Test
    void second_exam_of_an_examiner_on_one_day_costs_one() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_DAILY_LOAD))
          .given(exam("a").groups(G1).build(), exam("b").groups(G2).at(0, 13).build())
          .penalizesBy(1);
    }

    @Test
    void one_exam_a_day_and_rooms_of_one_sitting_are_fine() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_DAILY_LOAD))
          .given(
              exam("a1").groups(G1).sitting("a").build(),
              exam("a2").groups(G2).sitting("a").in(HALL_2).build(),
              exam("b").groups(G2).at(1, 9).build())
          .penalizesBy(0);
    }
  }

  private static final Set<DayOfWeek> MONDAY = Set.of(DayOfWeek.MONDAY);
  private static final LocalTime NOON = LocalTime.of(12, 45);

  @Nested
  class E8_TeacherUnavailable {
    @Test
    void an_exam_on_an_unavailable_day_is_a_hard_violation() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_UNAVAILABLE))
          .given(exam("a").build(), wish("T1", PreferenceKind.UNAVAILABLE, MONDAY, null, null))
          .penalizesBy(1);
    }

    @Test
    void another_day_or_teacher_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_UNAVAILABLE))
          .given(
              exam("a").at(1, 9).build(),
              exam("b").examiners("T2").build(),
              wish("T1", PreferenceKind.UNAVAILABLE, MONDAY, null, null))
          .penalizesBy(0);
    }
  }

  @Nested
  class E11_TeacherUnwanted {
    private final TeacherPreference afternoons =
        wish("T1", PreferenceKind.UNWANTED, Set.of(), LocalTime.of(13, 0), null);

    @Test
    void an_exam_in_an_unwanted_time_penalizes_one() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_UNWANTED))
          .given(exam("a").at(0, 13).build(), afternoons)
          .penalizesBy(1);
    }

    @Test
    void an_exam_that_runs_into_an_unwanted_time_penalizes() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_UNWANTED))
          .given(exam("a").at(0, 11).hours(3).build(), afternoons)
          .penalizesBy(1);
    }

    @Test
    void an_exam_that_ends_when_the_unwanted_time_starts_is_neutral() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_UNWANTED))
          .given(
              exam("a").at(0, 11).build(),
              wish("T1", PreferenceKind.UNWANTED, Set.of(), NOON, null))
          .penalizesBy(0);
    }

    @Test
    void a_neutral_time_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_UNWANTED))
          .given(exam("a").at(0, 9).build(), afternoons)
          .penalizesBy(0);
    }

    @Test
    void rooms_of_one_sitting_count_once() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_UNWANTED))
          .given(
              exam("a1").sitting("a").at(0, 13).build(),
              exam("a2").sitting("a").at(0, 13).in(HALL_2).build(),
              afternoons)
          .penalizesBy(1);
    }

    @Test
    void a_teacher_without_wishes_changes_nothing() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_UNWANTED))
          .given(exam("a").examiners("T2").at(0, 13).build(), afternoons)
          .penalizesBy(0);
    }
  }

  @Nested
  class E12_TeacherPreferred {
    private final TeacherPreference mondayMornings =
        wish("T1", PreferenceKind.PREFERRED, MONDAY, LocalTime.of(8, 0), NOON);

    @Test
    void an_exam_in_a_preferred_time_rewards_one() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_PREFERRED))
          .given(exam("a").at(0, 9).build(), mondayMornings)
          .rewardsWith(1);
    }

    @Test
    void an_exam_that_ends_exactly_at_the_end_still_counts() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_PREFERRED))
          .given(exam("a").at(0, 11).build(), mondayMornings)
          .rewardsWith(1);
    }

    @Test
    void an_afternoon_or_another_day_is_neutral() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_PREFERRED))
          .given(
              exam("a").at(0, 13).build(),
              exam("b").at(2, 9).build(),
              exam("c").at(0, 11).hours(3).build(),
              mondayMornings)
          .rewardsWith(0);
    }

    @Test
    void two_matching_wishes_and_rooms_of_one_sitting_count_once() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_PREFERRED))
          .given(
              exam("a1").sitting("a").build(),
              exam("a2").sitting("a").in(HALL_2).build(),
              mondayMornings,
              wish("T1", PreferenceKind.PREFERRED, Set.of(), null, null))
          .rewardsWith(1);
    }

    @Test
    void each_examiner_with_the_wish_counts() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_PREFERRED))
          .given(
              exam("a").examiners("T1", "T2").build(),
              mondayMornings,
              wish("T2", PreferenceKind.PREFERRED, MONDAY, null, null))
          .rewardsWith(2);
    }

    @Test
    void a_teacher_without_wishes_changes_nothing() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_PREFERRED))
          .given(exam("a").examiners("T2").build(), mondayMornings)
          .rewardsWith(0);
    }

    @Test
    void unwanted_and_unavailable_wishes_do_not_reward() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_PREFERRED))
          .given(
              exam("a").build(),
              wish("T1", PreferenceKind.UNWANTED, MONDAY, null, null),
              wish("T1", PreferenceKind.UNAVAILABLE, MONDAY, null, null))
          .rewardsWith(0);
    }
  }

  private static final LocalTime CLASS_START = LocalTime.of(9, 15);
  private static final LocalTime CLASS_END = LocalTime.of(11, 0);

  @Nested
  class E17_RoomWeeklyClass {
    private final WeeklyClass lecture = weekly(0, CLASS_START, CLASS_END, HALL);

    @Test
    void an_exam_in_the_room_of_a_class_costs_the_quarter_hours_they_overlap() {
      // 9:00-10:45 and 9:15-11:00 overlap 90 minutes.
      verifier
          .verifyThat(rule(ExamRule.ROOM_WEEKLY_CLASS))
          .given(exam("a").at(0, 9).in(HALL).build(), lecture)
          .penalizesBy(6);
    }

    @Test
    void every_exam_and_class_counts() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_WEEKLY_CLASS))
          .given(
              exam("a").at(0, 9).hours(3).build(),
              exam("b").at(0, 9).build(),
              lecture,
              weekly(0, LocalTime.of(11, 15), LocalTime.of(12, 45), HALL))
          .penalizesBy(7 + 2 + 6); // a until 11:45: 105 and 30 minutes, b: 90 minutes
    }

    @Test
    void an_exam_that_ends_when_the_class_begins_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_WEEKLY_CLASS))
          .given(exam("a").at(0, 9).build(), weekly(0, LocalTime.of(10, 45), LocalTime.NOON, HALL))
          .penalizesBy(0);
    }

    @Test
    void an_exam_that_begins_when_the_class_ends_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_WEEKLY_CLASS))
          .given(exam("a").at(0, 11).build(), lecture)
          .penalizesBy(0);
    }

    @Test
    void another_room_another_date_and_an_exam_without_a_room_are_fine() {
      verifier
          .verifyThat(rule(ExamRule.ROOM_WEEKLY_CLASS))
          .given(
              exam("a").at(0, 9).in(HALL_2).build(),
              exam("b").at(1, 9).in(HALL).build(),
              exam("c").at(0, 9).in(null).build(),
              lecture)
          .penalizesBy(0);
    }
  }

  @Nested
  class E18_TeacherWeeklyClass {
    private final WeeklyClass lecture = weekly(0, CLASS_START, CLASS_END, LAB, "T1");

    @Test
    void an_exam_during_a_class_of_an_examiner_penalizes_one() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_WEEKLY_CLASS))
          .given(exam("a").examiners("T2", "T1").at(0, 9).build(), lecture)
          .penalizesBy(1);
    }

    @Test
    void it_costs_20_soft_points_with_the_configured_weight() {
      Exam during = exam("a").at(0, 9).build();
      ExamSchedule schedule =
          new ExamSchedule(
              FULL_TIME,
              List.of(during.assignedSlot()),
              List.of(HALL, HALL_2, LAB),
              List.of(during),
              ExamSolveFixtures.defaultWeights().overrides());
      schedule.setWeeklyClasses(List.of(lecture));
      verifier.verifyThat().givenSolution(schedule).scores(HardSoftScore.ofSoft(-20));
    }

    @Test
    void a_sitting_in_three_rooms_counts_once() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_WEEKLY_CLASS))
          .given(
              exam("a1").sitting("a").in(HALL).build(),
              exam("a2").sitting("a").in(HALL_2).build(),
              exam("a3").sitting("a").in(LAB).build(),
              lecture)
          .penalizesBy(1);
    }

    @Test
    void an_exam_counts_before_it_has_a_room() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_WEEKLY_CLASS))
          .given(exam("a").at(0, 9).in(null).build(), lecture)
          .penalizesBy(1);
    }

    @Test
    void another_hour_date_or_teacher_is_fine() {
      verifier
          .verifyThat(rule(ExamRule.TEACHER_WEEKLY_CLASS))
          .given(
              exam("a").at(0, 11).build(),
              exam("b").at(1, 9).build(),
              exam("c").examiners("T2").at(0, 9).build(),
              weekly(0, CLASS_START, CLASS_END, HALL_2),
              lecture)
          .penalizesBy(0);
    }
  }

  @Nested
  class E19_KeepPlacement {

    /** An exam that started on the first day at 9:00 in the hall. */
    private Exam started(String id) {
      Exam exam = exam(id).at(0, 9).in(HALL).build();
      exam.rememberStart();
      return exam;
    }

    private void costs(int matches, Exam... exams) {
      verifier
          .verifyThat(rule(ExamRule.KEEP_PLACEMENT))
          .given((Object[]) exams)
          .penalizesBy(matches);
    }

    @Test
    void another_date_penalizes_one() {
      costs(1, started("a").place(ExamMother.slot(1, 9), HALL, false));
    }

    @Test
    void another_hour_penalizes_one() {
      costs(1, started("a").place(ExamMother.slot(0, 11), HALL, false));
    }

    @Test
    void another_room_penalizes_one() {
      costs(1, started("a").place(ExamMother.slot(0, 9), HALL_2, false));
    }

    @Test
    void another_date_hour_and_room_penalize_one_exam_once() {
      costs(1, started("a").place(ExamMother.slot(1, 11), HALL_2, false));
    }

    @Test
    void an_exam_that_lost_its_place_or_its_room_penalizes_one() {
      costs(
          2,
          started("a").place(null, null, false),
          started("b").place(ExamMother.slot(0, 9), null, false));
    }

    @Test
    void an_exam_at_its_start_is_fine() {
      costs(0, started("a"));
    }

    @Test
    void an_exam_without_a_start_is_fine_wherever_it_goes() {
      Exam slotOnly = exam("b").at(0, 9).in(null).build();
      slotOnly.rememberStart();
      costs(
          0,
          exam("a").at(1, 9).in(HALL_2).build(),
          slotOnly.place(ExamMother.slot(0, 9), HALL_2, false));
    }

    @Test
    void it_costs_the_configured_weight_and_nothing_when_it_is_off() {
      Exam moved = started("a").place(ExamMother.slot(0, 9), HALL_2, false);
      int weight = ExamSolveFixtures.defaultWeights().settingOf(ExamRule.KEEP_PLACEMENT).weight();
      ExamSchedule schedule =
          new ExamSchedule(
              FULL_TIME,
              List.of(moved.assignedSlot()),
              List.of(HALL, HALL_2, LAB),
              List.of(moved),
              ExamSolveFixtures.defaultWeights().overrides());
      verifier.verifyThat().givenSolution(schedule).scores(HardSoftScore.ofSoft(-weight));

      schedule.setConstraintWeightOverrides(
          ExamSolveFixtures.with(ExamRule.KEEP_PLACEMENT, new Setting(Level.OFF, weight))
              .overrides());
      verifier.verifyThat().givenSolution(schedule).scores(HardSoftScore.ZERO);
    }
  }
}
