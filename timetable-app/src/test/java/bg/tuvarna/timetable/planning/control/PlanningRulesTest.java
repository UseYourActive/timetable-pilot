package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.GYM;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.SEMINAR;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static bg.tuvarna.timetable.planning.control.RuleUnderTest.rule;
import static java.time.DayOfWeek.MONDAY;
import static java.time.DayOfWeek.TUESDAY;

import ai.timefold.solver.test.api.score.stream.ConstraintVerifier;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.ExerciseGroup;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.LocalTime;
import java.util.List;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/** The planning rules of docs/spec.md that are new in this pilot, one nested class per rule. */
class PlanningRulesTest {

  private final ConstraintVerifier<TimetableConstraintProvider, Timetable> verifier =
      ConstraintVerifier.build(new TimetableConstraintProvider(), Timetable.class, Lesson.class);

  @Nested
  class R1_TeachingWindow {
    @Test
    void class_ending_by_20_00_is_fine() {
      Lesson late = lesson().hours(3).at(MONDAY, 11).build();
      verifier.verifyThat(rule(Rule.TEACHING_WINDOW)).given(late).penalizesBy(0);
    }

    @Test
    void class_running_past_20_00_penalizes() {
      Lesson tooLong = lesson().hours(4).at(MONDAY, 11).build();
      verifier.verifyThat(rule(Rule.TEACHING_WINDOW)).given(tooLong).penalizesBy(1);
    }
  }

  @Nested
  class R1_ClassStart {
    @Test
    void two_hour_class_at_a_period_start_is_fine() {
      Lesson a = lesson().hours(2).at(MONDAY, 3).build();
      verifier.verifyThat(rule(Rule.CLASS_START)).given(a).penalizesBy(0);
    }

    @Test
    void two_hour_class_at_8_15_penalizes() {
      Lesson a = lesson().hours(2).at(MONDAY, 2).build();
      verifier.verifyThat(rule(Rule.CLASS_START)).given(a).penalizesBy(1);
    }

    @Test
    void three_hour_class_at_8_15_or_14_15_is_fine() {
      Lesson morning = lesson().hours(3).at(MONDAY, 2).build();
      Lesson afternoon = lesson().hours(3).at(TUESDAY, 8).build();
      verifier.verifyThat(rule(Rule.CLASS_START)).given(morning, afternoon).penalizesBy(0);
    }

    @Test
    void three_hour_class_at_11_15_penalizes() {
      Lesson a = lesson().hours(3).at(MONDAY, 5).build();
      verifier.verifyThat(rule(Rule.CLASS_START)).given(a).penalizesBy(1);
    }
  }

  @Nested
  class R3_MaritimeTerm {
    @Test
    void maritime_class_within_week_10_is_fine() {
      Lesson a = lesson().weeks(WeekSet.range(1, 10)).lastTermWeek(10).build();
      verifier.verifyThat(rule(Rule.TERM_WEEKS)).given(a).penalizesBy(0);
    }

    @Test
    void maritime_class_after_week_10_penalizes() {
      Lesson a = lesson().weeks(WeekSet.range(1, 15)).lastTermWeek(10).build();
      verifier.verifyThat(rule(Rule.TERM_WEEKS)).given(a).penalizesBy(1);
    }

    @Test
    void regular_class_until_week_15_is_fine() {
      Lesson a = lesson().weeks(WeekSet.range(1, 15)).build();
      verifier.verifyThat(rule(Rule.TERM_WEEKS)).given(a).penalizesBy(0);
    }
  }

  @Nested
  class R5_LunchBreak {
    @Test
    void two_hour_class_in_period_3_ends_at_12_45() {
      Lesson a = lesson().hours(2).at(MONDAY, 5).build();
      verifier.verifyThat(rule(Rule.LUNCH_BREAK)).given(a).penalizesBy(0);
    }

    @Test
    void three_hour_class_from_11_15_runs_into_lunch() {
      Lesson a = lesson().hours(3).at(MONDAY, 5).build();
      verifier.verifyThat(rule(Rule.LUNCH_BREAK)).given(a).penalizesBy(1);
    }

    @Test
    void three_hour_class_from_9_15_ends_before_lunch() {
      Lesson a = lesson().hours(3).at(MONDAY, 3).build();
      verifier.verifyThat(rule(Rule.LUNCH_BREAK)).given(a).penalizesBy(0);
    }

    @Test
    void afternoon_class_is_fine() {
      Lesson a = lesson().hours(3).at(MONDAY, 7).build();
      verifier.verifyThat(rule(Rule.LUNCH_BREAK)).given(a).penalizesBy(0);
    }
  }

  @Nested
  class R6_MaxDailyHours {
    @Test
    void six_hours_a_day_is_fine() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().teacher(T2).groups(A).at(MONDAY, 3).in(HALL_2).build();
      Lesson c = lesson().groups(A).at(MONDAY, 7).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(a, b, c).penalizesBy(0);
    }

    @Test
    void eight_hours_a_day_penalizes_the_two_extra_hours() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson c = lesson().groups(A).at(MONDAY, 7).build();
      Lesson d = lesson().groups(A).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(a, b, c, d).penalizesBy(2);
    }

    @Test
    void hours_are_counted_per_week() {
      // 4 hours every week plus 2+2 hours in alternating weeks: at most 6 in any week
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson odd = lesson().groups(A).weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 7).build();
      Lesson even = lesson().groups(A).weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 7).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(a, b, odd, even).penalizesBy(0);
    }

    @Test
    void each_subgroup_has_its_own_day() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson c = lesson().groups(B).at(MONDAY, 7).build();
      Lesson d = lesson().groups(B).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(a, b, c, d).penalizesBy(0);
    }
  }

  @Nested
  class R7_NoLecturesOnlyDay {
    @Test
    void day_with_only_lectures_penalizes() {
      Lesson lecture = lesson().groups(A).at(MONDAY, 1).build();
      Lesson labOtherDay = lesson().type(LessonType.LAB).groups(A).at(TUESDAY, 1).in(LAB).build();
      verifier
          .verifyThat(rule(Rule.LECTURES_ONLY_DAY))
          .given(lecture, labOtherDay, new ExerciseGroup(A))
          .penalizesBy(1);
    }

    @Test
    void day_with_a_lecture_and_a_lab_is_fine() {
      Lesson lecture = lesson().groups(A).at(MONDAY, 1).build();
      Lesson lab = lesson().type(LessonType.LAB).groups(A).at(MONDAY, 3).in(LAB).build();
      verifier
          .verifyThat(rule(Rule.LECTURES_ONLY_DAY))
          .given(lecture, lab, new ExerciseGroup(A))
          .penalizesBy(0);
    }

    @Test
    void a_seminar_also_breaks_the_lecture_only_day() {
      Lesson lecture = lesson().groups(A).at(MONDAY, 1).build();
      Lesson seminar =
          lesson().type(LessonType.SEMINAR).groups(A).at(MONDAY, 3).in(SEMINAR).build();
      verifier
          .verifyThat(rule(Rule.LECTURES_ONLY_DAY))
          .given(lecture, seminar, new ExerciseGroup(A))
          .penalizesBy(0);
    }

    @Test
    void week_without_the_lab_counts_as_lectures_only() {
      Lesson lecture = lesson().groups(A).at(MONDAY, 1).build();
      Lesson firstHalfLab =
          lesson()
              .type(LessonType.LAB)
              .groups(A)
              .weeks(WeekSet.range(1, 7))
              .at(MONDAY, 3)
              .in(LAB)
              .build();
      verifier
          .verifyThat(rule(Rule.LECTURES_ONLY_DAY))
          .given(lecture, firstHalfLab, new ExerciseGroup(A))
          .penalizesBy(1);
    }

    @Test
    void subgroup_without_any_other_class_in_the_data_is_exempt() {
      Lesson lecture = lesson().groups(OTHER).at(MONDAY, 1).build();
      verifier.verifyThat(rule(Rule.LECTURES_ONLY_DAY)).given(lecture).penalizesBy(0);
    }
  }

  @Nested
  class R8_SportLast {
    @Test
    void class_after_sport_penalizes() {
      Lesson sport = lesson().type(LessonType.SPORT).groups(A, B).at(MONDAY, 7).in(GYM).build();
      Lesson later = lesson().groups(A).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.SPORT_LAST)).given(sport, later).penalizesBy(1);
    }

    @Test
    void class_before_sport_is_fine() {
      Lesson sport = lesson().type(LessonType.SPORT).groups(A, B).at(MONDAY, 7).in(GYM).build();
      Lesson earlier = lesson().groups(A).at(MONDAY, 1).build();
      verifier.verifyThat(rule(Rule.SPORT_LAST)).given(sport, earlier).penalizesBy(0);
    }

    @Test
    void other_groups_and_days_are_not_affected() {
      Lesson sport = lesson().type(LessonType.SPORT).groups(A).at(MONDAY, 7).in(GYM).build();
      Lesson otherGroup = lesson().groups(OTHER).at(MONDAY, 9).build();
      Lesson otherDay = lesson().groups(A).at(TUESDAY, 9).build();
      verifier.verifyThat(rule(Rule.SPORT_LAST)).given(sport, otherGroup, otherDay).penalizesBy(0);
    }

    @Test
    void empty_sport_input_never_penalizes() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.SPORT_LAST)).given(a, b).penalizesBy(0);
    }
  }

  @Nested
  class R10_Conflicts {
    @Test
    void three_hour_class_overlaps_the_next_period() {
      Lesson longOne = lesson().teacher(T1).groups(A).hours(3).at(MONDAY, 1).build();
      Lesson next = lesson().teacher(T1).groups(B).at(MONDAY, 3).in(HALL_2).build();
      verifier.verifyThat(rule(Rule.TEACHER_CONFLICT)).given(longOne, next).penalizesBy(1);
    }

    @Test
    void first_and_second_half_of_term_share_a_slot() {
      Lesson first = lesson().groups(A).weeks(WeekSet.range(1, 7)).build();
      Lesson second = lesson().groups(A).weeks(WeekSet.range(8, 15)).build();
      verifier.verifyThat(rule(Rule.STUDENT_GROUP_CONFLICT)).given(first, second).penalizesBy(0);
      verifier.verifyThat(rule(Rule.ROOM_CONFLICT)).given(first, second).penalizesBy(0);
    }

    @Test
    void different_days_never_conflict() {
      Lesson a = lesson().at(MONDAY, 1).build();
      Lesson b = lesson().at(TUESDAY, 1).build();
      verifier.verifyThat(rule(Rule.ROOM_CONFLICT)).given(a, b).penalizesBy(0);
      verifier.verifyThat(rule(Rule.TEACHER_CONFLICT)).given(a, b).penalizesBy(0);
    }

    @Test
    void sports_hall_hosts_several_groups() {
      Lesson a = lesson().type(LessonType.SPORT).groups(A).in(GYM).build();
      Lesson b = lesson().type(LessonType.SPORT).teacher(T2).groups(OTHER).in(GYM).build();
      verifier.verifyThat(rule(Rule.ROOM_CONFLICT)).given(a, b).penalizesBy(0);
    }
  }

  @Nested
  class R11_FixedCommitments {
    private final Teacher council =
        LessonMother.blockedTeacher(
            new BlockedTime(TUESDAY, LocalTime.of(13, 0), LocalTime.of(15, 0), "КАТЕДРЕН СЪВЕТ"));

    @Test
    void class_during_the_council_penalizes() {
      Lesson a = lesson().teacher(council).at(TUESDAY, 7).build();
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(a).penalizesBy(1);
    }

    @Test
    void class_ending_before_the_council_is_fine() {
      Lesson a = lesson().teacher(council).at(TUESDAY, 5).build();
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(a).penalizesBy(0);
    }

    @Test
    void same_hours_on_another_day_are_fine() {
      Lesson a = lesson().teacher(council).at(MONDAY, 7).build();
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(a).penalizesBy(0);
    }
  }

  @Nested
  class R12_Rooms {
    @Test
    void room_not_named_in_the_perfokarta_penalizes() {
      Lesson a = lesson().allowedRooms("408 ТВ", "203 ТВ").in(HALL).build();
      verifier.verifyThat(rule(Rule.ROOM_REQUEST)).given(a).penalizesBy(1);
    }

    @Test
    void any_named_room_is_fine() {
      Lesson a = lesson().allowedRooms("408 ТВ", "203 ТВ").in(LAB).build();
      verifier.verifyThat(rule(Rule.ROOM_REQUEST)).given(a).penalizesBy(0);
    }

    @Test
    void no_named_room_allows_any_room() {
      Lesson a = lesson().in(HALL).build();
      verifier.verifyThat(rule(Rule.ROOM_REQUEST)).given(a).penalizesBy(0);
    }

    @Test
    void projector_needed_but_missing_penalizes() {
      Lesson a = lesson().projector(true).in(SEMINAR).build();
      verifier.verifyThat(rule(Rule.ROOM_MULTIMEDIA)).given(a).penalizesBy(1);
    }

    @Test
    void computer_needed_but_missing_penalizes() {
      Lesson a = lesson().projector(true).pc(true).in(HALL_2).build();
      verifier.verifyThat(rule(Rule.ROOM_MULTIMEDIA)).given(a).penalizesBy(1);
    }

    @Test
    void equipped_room_is_fine() {
      Lesson a = lesson().projector(true).pc(true).in(HALL).build();
      Lesson b = lesson().in(SEMINAR).build();
      verifier.verifyThat(rule(Rule.ROOM_MULTIMEDIA)).given(a, b).penalizesBy(0);
    }
  }

  @Nested
  class R13_Gaps {
    @Test
    void lunch_is_not_a_gap() {
      Lesson morning = lesson().teacher(T1).at(MONDAY, 5).build();
      Lesson afternoon = lesson().teacher(T1).at(MONDAY, 7).build();
      verifier.verifyThat(rule(Rule.TEACHER_GAPS)).given(morning, afternoon).penalizesBy(0);
    }

    @Test
    void parallel_odd_and_even_classes_are_not_a_gap() {
      Lesson odd = lesson().groups(A).weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 1).build();
      Lesson even = lesson().groups(A).weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 1).build();
      Lesson next = lesson().groups(A).at(MONDAY, 3).build();
      verifier.verifyThat(rule(Rule.STUDENT_GAPS)).given(odd, even, next).penalizesBy(0);
    }

    @Test
    void gaps_add_up_over_the_day() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 5).build();
      Lesson c = lesson().groups(A).at(MONDAY, 11).build();
      verifier.verifyThat(rule(Rule.STUDENT_GAPS)).given(a, b, c).penalizesBy(6);
    }
  }

  @Test
  void a_valid_week_has_no_hard_violations() {
    Lesson lecture = lesson().groups(A, B).at(MONDAY, 1).in(HALL).build();
    Lesson labA = lesson().type(LessonType.LAB).teacher(T2).groups(A).at(MONDAY, 3).in(LAB).build();
    Lesson labB = lesson().type(LessonType.LAB).teacher(T2).groups(B).at(MONDAY, 5).in(LAB).build();
    verifier
        .verifyThat()
        .given(lecture, labA, labB)
        .scores(ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore.ofSoft(-2));
  }

  @Nested
  class R15_KeepPlacement {
    @Test
    void fresh_run_without_a_start_placement_is_fine() {
      Lesson fresh = lesson().at(MONDAY, 1).build();
      verifier.verifyThat(rule(Rule.KEEP_PLACEMENT)).given(fresh).penalizesBy(0);
    }

    @Test
    void class_where_it_started_is_fine() {
      Lesson kept = lesson().at(MONDAY, 3).build();
      kept.rememberStart();
      verifier.verifyThat(rule(Rule.KEEP_PLACEMENT)).given(kept).penalizesBy(0);
    }

    @Test
    void class_moved_to_another_time_penalizes() {
      Lesson moved = lesson().at(MONDAY, 3).build();
      moved.rememberStart();
      moved.setTimeslot(new Timeslot(TUESDAY, 3));
      verifier.verifyThat(rule(Rule.KEEP_PLACEMENT)).given(moved).penalizesBy(1);
    }

    @Test
    void class_moved_to_another_room_penalizes() {
      Lesson moved =
          new Lesson(lesson().spec(), List.of(HALL, HALL_2), new Timeslot(MONDAY, 3), HALL);
      moved.rememberStart();
      moved.setRoom(HALL_2);
      verifier.verifyThat(rule(Rule.KEEP_PLACEMENT)).given(moved).penalizesBy(1);
    }

    @Test
    void class_moved_in_time_and_room_counts_once() {
      Lesson moved =
          new Lesson(lesson().spec(), List.of(HALL, HALL_2), new Timeslot(MONDAY, 3), HALL);
      moved.rememberStart();
      moved.setTimeslot(new Timeslot(TUESDAY, 4));
      moved.setRoom(HALL_2);
      verifier.verifyThat(rule(Rule.KEEP_PLACEMENT)).given(moved).penalizesBy(1);
    }

    @Test
    void class_unplaced_by_the_solver_penalizes() {
      Lesson moved = lesson().at(MONDAY, 3).build();
      moved.rememberStart();
      moved.setTimeslot(null);
      moved.setRoom(null);
      verifier.verifyThat(rule(Rule.KEEP_PLACEMENT)).given(moved).penalizesBy(1);
    }

    @Test
    void class_unplaced_at_the_start_is_fine_wherever_it_goes() {
      Lesson unplaced = new Lesson(lesson().spec(), List.of(HALL));
      unplaced.rememberStart();
      unplaced.setTimeslot(new Timeslot(MONDAY, 1));
      unplaced.setRoom(HALL);
      verifier.verifyThat(rule(Rule.KEEP_PLACEMENT)).given(unplaced).penalizesBy(0);
    }
  }
}
