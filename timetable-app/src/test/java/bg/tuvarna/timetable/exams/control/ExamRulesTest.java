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

import ai.timefold.solver.core.api.score.stream.Constraint;
import ai.timefold.solver.core.api.score.stream.ConstraintFactory;
import ai.timefold.solver.test.api.score.stream.ConstraintVerifier;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.planning.entity.RoomType;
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
}
