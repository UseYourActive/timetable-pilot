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
import static bg.tuvarna.timetable.planning.control.RuleConstraint.rule;
import static java.time.DayOfWeek.FRIDAY;
import static java.time.DayOfWeek.MONDAY;
import static java.time.DayOfWeek.THURSDAY;
import static java.time.DayOfWeek.TUESDAY;
import static java.time.DayOfWeek.WEDNESDAY;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.test.api.score.stream.ConstraintVerifier;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PkMembership;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.control.Memberships;
import bg.tuvarna.timetable.planning.entity.Availability;
import bg.tuvarna.timetable.planning.entity.AvailabilitySlot;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.CalendarDay;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.DailyHoursMatch;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.ExerciseGroup;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TeacherDailyHoursMatch;
import bg.tuvarna.timetable.planning.entity.TeacherHoursLimit;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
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

    @Test
    void no_class_matches_after_an_import_of_the_whole_university() {
      Object[] placed =
          new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
              .assemble(Fixtures.universityExport()).lessons().stream()
                  .map(spec -> new Lesson(spec, List.of(HALL), new Timeslot(MONDAY, 1), HALL))
                  .toArray();
      assertThat(placed).hasSize(2437);
      verifier.verifyThat(rule(Rule.TERM_WEEKS)).given(placed).penalizesBy(0);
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
    /** The default limit of 6 hours; the rule reads it as a problem fact (#21). */
    private final DailyHoursLimits defaults = DailyHoursLimits.DEFAULT;

    /** Course 1 of A's specialty may have 8 hours a day, every other programme 6. */
    private final DailyHoursLimits listed =
        new DailyHoursLimits(
            6, List.of(new DailyHoursLimits.Limit("Софтуерни и интернет технологии", 1, 8)));

    @Test
    void six_hours_a_day_is_fine() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().teacher(T2).groups(A).at(MONDAY, 3).in(HALL_2).build();
      Lesson c = lesson().groups(A).at(MONDAY, 7).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(defaults, a, b, c).penalizesBy(0);
    }

    @Test
    void one_hour_above_the_limit_penalizes_one() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson c = lesson().groups(A).at(MONDAY, 7).build();
      Lesson d = lesson().groups(A).hours(1).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(defaults, a, b, c, d).penalizesBy(1);
      verifier
          .verifyThat(rule(Rule.MAX_DAILY_HOURS))
          .given(defaults, a, b, c, d)
          .justifiesWithExactly(new DailyHoursMatch(A, new CalendarDay(MONDAY, null), 7, 6, false));
    }

    @Test
    void eight_hours_a_day_penalizes_the_two_extra_hours() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson c = lesson().groups(A).at(MONDAY, 7).build();
      Lesson d = lesson().groups(A).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(defaults, a, b, c, d).penalizesBy(2);
    }

    @Test
    void a_listed_programme_has_its_own_limit() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson c = lesson().groups(A).at(MONDAY, 7).build();
      Lesson d = lesson().groups(A).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(listed, a, b, c, d).penalizesBy(0);
      Lesson e = lesson().groups(A).hours(1).at(MONDAY, 11).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(listed, a, b, c, d, e).penalizesBy(1);
      verifier
          .verifyThat(rule(Rule.MAX_DAILY_HOURS))
          .given(listed, a, b, c, d, e)
          .justifiesWithExactly(new DailyHoursMatch(A, new CalendarDay(MONDAY, null), 9, 8, true));
    }

    @Test
    void another_course_of_a_listed_specialty_keeps_the_default() {
      StudentGroup second =
          new StudentGroup("Софтуерни и интернет технологии", 2, "BULGARIAN", "1", "а");
      Lesson a = lesson().groups(second).at(MONDAY, 1).build();
      Lesson b = lesson().groups(second).at(MONDAY, 3).build();
      Lesson c = lesson().groups(second).at(MONDAY, 7).build();
      Lesson d = lesson().groups(second).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(listed, a, b, c, d).penalizesBy(2);
    }

    @Test
    void hours_are_counted_per_week() {
      // 4 hours every week plus 2+2 hours in alternating weeks: at most 6 in any week
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson odd = lesson().groups(A).weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 7).build();
      Lesson even = lesson().groups(A).weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 7).build();
      verifier
          .verifyThat(rule(Rule.MAX_DAILY_HOURS))
          .given(defaults, a, b, odd, even)
          .penalizesBy(0);
    }

    @Test
    void odd_and_even_weeks_are_counted_separately_with_an_own_limit() {
      // 6 hours every week plus 2 odd and 2 even: 8 in any week, the listed limit; 2 more odd: 10
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson c = lesson().groups(A).at(MONDAY, 7).build();
      Lesson odd = lesson().groups(A).weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 9).build();
      Lesson even = lesson().groups(A).weeks(WeekSet.fullTerm().evenWeeks()).at(MONDAY, 9).build();
      verifier
          .verifyThat(rule(Rule.MAX_DAILY_HOURS))
          .given(listed, a, b, c, odd, even)
          .penalizesBy(0);
      Lesson oddMore =
          lesson().groups(A).weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 11).build();
      verifier
          .verifyThat(rule(Rule.MAX_DAILY_HOURS))
          .given(listed, a, b, c, odd, even, oddMore)
          .penalizesBy(2);
    }

    @Test
    void each_subgroup_has_its_own_day() {
      Lesson a = lesson().groups(A).at(MONDAY, 1).build();
      Lesson b = lesson().groups(A).at(MONDAY, 3).build();
      Lesson c = lesson().groups(B).at(MONDAY, 7).build();
      Lesson d = lesson().groups(B).at(MONDAY, 9).build();
      verifier.verifyThat(rule(Rule.MAX_DAILY_HOURS)).given(defaults, a, b, c, d).penalizesBy(0);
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
    void a_part_time_date_with_only_lectures_is_fine() {
      Lesson lecture = lesson().groups(A).hours(3).on(LocalDate.of(2026, 9, 1), 2).build();
      Lesson labOtherDate =
          lesson()
              .type(LessonType.LAB)
              .groups(A)
              .hours(3)
              .on(LocalDate.of(2026, 9, 2), 2)
              .in(LAB)
              .build();
      verifier
          .verifyThat(rule(Rule.LECTURES_ONLY_DAY))
          .given(lecture, labOtherDate, new ExerciseGroup(A))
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
  class R11_DatedAbsences {
    /** A Wednesday before the first teaching day. */
    private static final LocalDate AWAY = LocalDate.of(2026, 9, 9);

    private static final LocalDate TERM_START = LocalDate.of(2026, 9, 14);

    private final Teacher absent = away(T1, AWAY, LocalTime.of(9, 0), LocalTime.of(13, 0));

    private static Teacher away(Teacher teacher, LocalDate date, LocalTime from, LocalTime to) {
      return teacher.withAbsences(List.of(new DatedAbsence(teacher.id(), date, from, to, "ДИ")));
    }

    private static Lesson partTime(Teacher teacher, LocalDate date, int startHour, int hours) {
      Lesson lesson =
          lesson().teacher(teacher).groups(OTHER).hours(hours).on(date, startHour).build();
      lesson.setTermStart(TERM_START);
      return lesson;
    }

    private void penalizes(Lesson lesson, int times) {
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(lesson).penalizesBy(times);
    }

    @Test
    void part_time_class_during_an_absence_penalizes_before_and_in_the_term() {
      penalizes(partTime(absent, AWAY, 2, 3), 1);
      LocalDate inTerm = LocalDate.of(2026, 9, 16);
      penalizes(
          partTime(away(T1, inTerm, LocalTime.of(9, 0), LocalTime.of(13, 0)), inTerm, 2, 3), 1);
    }

    @Test
    void another_date_other_hours_or_another_teacher_are_fine() {
      penalizes(partTime(absent, AWAY.plusDays(1), 2, 3), 0);
      penalizes(partTime(absent, AWAY.plusWeeks(1), 2, 3), 0);
      penalizes(partTime(absent, AWAY, 8, 3), 0);
      Teacher other = T2.withAbsences(absent.absences());
      penalizes(partTime(other, AWAY, 2, 3), 0);
    }

    @Test
    void the_edges_follow_the_part_time_hours() {
      // The noon block ends at 13:00 on the part-time sheets, not at 12:45.
      penalizes(partTime(away(T1, AWAY, LocalTime.of(12, 50), LocalTime.of(14, 0)), AWAY, 5, 2), 1);
      penalizes(partTime(away(T1, AWAY, LocalTime.of(13, 0), LocalTime.of(14, 15)), AWAY, 5, 2), 0);
      penalizes(partTime(away(T1, AWAY, LocalTime.of(13, 0), LocalTime.of(14, 15)), AWAY, 8, 3), 0);
    }

    @Test
    void weekly_class_on_the_weekday_of_an_absence_is_fine() {
      penalizes(lesson().teacher(absent).at(AWAY.getDayOfWeek(), 3).build(), 0);
    }

    @Test
    void absence_without_hours_blocks_the_whole_date() {
      PkMembership noHours = new PkMembership().syvet("ДИ").dates(List.of(AWAY.toString()));
      Teacher allDay = T1.withAbsences(Memberships.datedAbsences(T1.id(), noHours));
      for (int start : List.of(2, 8)) {
        penalizes(partTime(allDay, AWAY, start, 3), 1);
      }
      for (int start : List.of(5, 11)) {
        penalizes(partTime(allDay, AWAY, start, 2), 1);
      }
      penalizes(partTime(allDay, AWAY.plusDays(1), 2, 3), 0);
    }

    @Test
    void class_overlapping_a_weekly_commitment_and_an_absence_counts_once() {
      LocalDate inTerm = LocalDate.of(2026, 9, 15);
      Teacher council =
          LessonMother.blockedTeacher(
              new BlockedTime(TUESDAY, LocalTime.of(8, 0), LocalTime.of(11, 0), "съвет"));
      Teacher both = away(council, inTerm, LocalTime.of(8, 0), LocalTime.of(11, 0));
      penalizes(partTime(both, inTerm, 2, 3), 1);
    }

    @Test
    void entered_availability_keeps_the_absences() {
      Teacher entered =
          absent.withAvailability(
              List.of(new AvailabilitySlot(MONDAY, 1, Availability.UNAVAILABLE)));
      penalizes(partTime(entered, AWAY, 2, 3), 1);
    }
  }

  @Nested
  class R11_EnteredImpossibleHours {
    // Hours 5 and 6 (11:15–12:45) on Tuesday are impossible.
    private final Teacher teacher =
        T1.withAvailability(
            List.of(
                new AvailabilitySlot(TUESDAY, 5, Availability.UNAVAILABLE),
                new AvailabilitySlot(TUESDAY, 6, Availability.UNAVAILABLE)));

    @Test
    void class_partly_overlapping_penalizes() {
      Lesson a = lesson().teacher(teacher).at(TUESDAY, 4).build();
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(a).penalizesBy(1);
    }

    @Test
    void class_exactly_touching_is_fine() {
      Lesson before = lesson().teacher(teacher).at(TUESDAY, 3).build();
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(before).penalizesBy(0);
    }

    @Test
    void class_not_overlapping_is_fine() {
      Lesson a = lesson().teacher(teacher).at(MONDAY, 5).build();
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(a).penalizesBy(0);
    }

    @Test
    void imported_commitments_stay_and_entries_replace_each_other() {
      BlockedTime council =
          new BlockedTime(MONDAY, LocalTime.of(13, 30), LocalTime.of(15, 0), "КАТЕДРЕН СЪВЕТ");
      Teacher busy =
          LessonMother.blockedTeacher(council)
              .withAvailability(List.of(new AvailabilitySlot(TUESDAY, 5, Availability.UNAVAILABLE)))
              .withAvailability(
                  List.of(new AvailabilitySlot(TUESDAY, 7, Availability.UNAVAILABLE)));
      assertThat(busy.blocked()).hasSize(2).contains(council);
      assertThat(busy.isBlocked(TUESDAY, 5, 1)).isFalse();
      assertThat(busy.isBlocked(TUESDAY, 7, 1)).isTrue();
    }
  }

  @Nested
  class R16_TeacherWishes {
    // Hours 5 and 6 on Tuesday are unwanted.
    private final Teacher unwanted =
        T1.withAvailability(
            List.of(
                new AvailabilitySlot(TUESDAY, 5, Availability.UNWANTED),
                new AvailabilitySlot(TUESDAY, 6, Availability.UNWANTED)));

    // Only hours 1 to 4 on Monday are preferred.
    private final Teacher mornings =
        T1.withAvailability(
            List.of(1, 2, 3, 4).stream()
                .map(hour -> new AvailabilitySlot(MONDAY, hour, Availability.PREFERRED))
                .toList());

    @Test
    void class_partly_overlapping_an_unwanted_hour_penalizes_per_hour() {
      Lesson a = lesson().teacher(unwanted).at(TUESDAY, 4).build();
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(a).penalizesBy(1);
    }

    @Test
    void class_wholly_in_unwanted_hours_penalizes_both_hours() {
      Lesson a = lesson().teacher(unwanted).at(TUESDAY, 5).build();
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(a).penalizesBy(2);
    }

    @Test
    void class_exactly_touching_unwanted_hours_is_fine() {
      Lesson a = lesson().teacher(unwanted).at(TUESDAY, 3).build();
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(a).penalizesBy(0);
    }

    @Test
    void class_not_overlapping_unwanted_hours_is_fine() {
      Lesson a = lesson().teacher(unwanted).at(MONDAY, 5).build();
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(a).penalizesBy(0);
    }

    @Test
    void class_inside_preferred_hours_is_fine() {
      Lesson a = lesson().teacher(mornings).at(MONDAY, 3).build();
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(a).penalizesBy(0);
    }

    @Test
    void class_partly_outside_preferred_hours_penalizes_the_hours_outside() {
      Lesson a = lesson().teacher(mornings).hours(3).at(MONDAY, 3).build();
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(a).penalizesBy(1);
    }

    @Test
    void class_on_a_day_without_preferred_hours_penalizes_every_hour() {
      Lesson a = lesson().teacher(mornings).at(TUESDAY, 1).build();
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(a).penalizesBy(2);
    }

    @Test
    void part_time_class_before_the_term_is_not_judged() {
      LocalDate termStart = LocalDate.of(2026, 9, 14);
      Lesson before = lesson().teacher(unwanted).on(LocalDate.of(2026, 9, 8), 5).build();
      before.setTermStart(termStart);
      Lesson inTerm = lesson().teacher(unwanted).on(LocalDate.of(2026, 9, 15), 5).build();
      inTerm.setTermStart(termStart);
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(before).penalizesBy(0);
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(inTerm).penalizesBy(2);
    }

    @Test
    void teacher_without_entries_is_planned_as_before() {
      Lesson a = lesson().teacher(T1.withAvailability(List.of())).at(TUESDAY, 5).build();
      verifier.verifyThat(rule(Rule.TEACHER_PREFERENCE)).given(a).penalizesBy(0);
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(a).penalizesBy(0);
    }

    @Test
    void the_match_names_the_ignored_wish() {
      Lesson a = lesson().teacher(unwanted).at(TUESDAY, 5).build();
      assertThat(unwanted.ignoredWish(TUESDAY, 5, 2))
          .get()
          .hasToString(
              "Желание на ДОЦ ПЪРВИ ПРЕПОДАВАТЕЛ: нежелан вторник 5. час (11:15), 6. час (12:00)");
      verifier
          .verifyThat(rule(Rule.TEACHER_PREFERENCE))
          .given(a)
          .justifiesWith(
              ai.timefold.solver.core.api.score.stream.DefaultConstraintJustification.of(
                  ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore.ofSoft(-2),
                  a,
                  unwanted.ignoredWish(TUESDAY, 5, 2).orElseThrow()));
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

    @Test
    void gap_of_even_weeks_only_penalizes_group_and_teacher() {
      Lesson first = lesson().teacher(T1).groups(A).at(MONDAY, 1).build();
      Lesson odd =
          lesson().teacher(T1).groups(A).weeks(WeekSet.fullTerm().oddWeeks()).at(MONDAY, 3).build();
      Lesson last = lesson().teacher(T1).groups(A).at(MONDAY, 5).build();
      verifier.verifyThat(rule(Rule.STUDENT_GAPS)).given(first, odd, last).penalizesBy(2);
      verifier.verifyThat(rule(Rule.TEACHER_GAPS)).given(first, odd, last).penalizesBy(2);
    }

    @Test
    void classes_that_never_meet_in_a_week_are_no_gap_for_group_and_teacher() {
      WeekSet term = WeekSet.fullTerm();
      Lesson odd = lesson().teacher(T1).groups(A).weeks(term.oddWeeks()).at(MONDAY, 1).build();
      Lesson even = lesson().teacher(T1).groups(A).weeks(term.evenWeeks()).at(MONDAY, 5).build();
      verifier.verifyThat(rule(Rule.STUDENT_GAPS)).given(odd, even).penalizesBy(0);
      verifier.verifyThat(rule(Rule.TEACHER_GAPS)).given(odd, even).penalizesBy(0);
    }

    @Test
    void group_has_no_gap_after_the_end_of_its_own_term() {
      Map<StudentGroup, Integer> shorter = Map.of(A, 10);
      Lesson first = lesson().groups(A, B).shorterTerms(shorter).at(MONDAY, 1).build();
      Lesson middle = lesson().groups(A, B).weeks(WeekSet.range(1, 10)).at(MONDAY, 3).build();
      Lesson last = lesson().groups(A, B).shorterTerms(shorter).at(MONDAY, 5).build();
      // A leaves after week 10; B waits in weeks 11-15.
      verifier.verifyThat(rule(Rule.STUDENT_GAPS)).given(first, middle, last).penalizesBy(2);
    }
  }

  @Test
  void a_valid_week_has_no_hard_violations() {
    Lesson lecture = lesson().groups(A, B).at(MONDAY, 1).in(HALL).build();
    Lesson labA = lesson().type(LessonType.LAB).teacher(T2).groups(A).at(MONDAY, 3).in(LAB).build();
    Lesson labB = lesson().type(LessonType.LAB).teacher(T2).groups(B).at(MONDAY, 5).in(LAB).build();
    // 1б waits in hours 3 and 4 (R13): -2; 1а goes from 608 Е straight to 408 ТВ (R19): -1
    verifier
        .verifyThat()
        .given(lecture, labA, labB)
        .scores(ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore.ofSoft(-3));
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

  /** The period of the official part-time sheets: 31.08–19.09.2026, 07.09.2026 a holiday. */
  private static final PartTimePeriod PERIOD =
      new PartTimePeriod(
          LocalDate.of(2026, 8, 31), LocalDate.of(2026, 9, 19), Set.of(LocalDate.of(2026, 9, 7)));

  @Nested
  class R9_PartTimePeriod {
    @Test
    void class_inside_the_period_is_fine() {
      Lesson inside = lesson().hours(3).on(LocalDate.of(2026, 9, 1), 2).build();
      verifier.verifyThat(rule(Rule.PART_TIME_PERIOD)).given(inside, PERIOD).penalizesBy(0);
    }

    @Test
    void first_and_last_day_are_inside() {
      Lesson first = lesson().hours(3).on(LocalDate.of(2026, 8, 31), 2).build();
      Lesson last = lesson().hours(3).on(LocalDate.of(2026, 9, 19), 8).build();
      verifier.verifyThat(rule(Rule.PART_TIME_PERIOD)).given(first, last, PERIOD).penalizesBy(0);
    }

    @Test
    void day_before_and_day_after_penalize() {
      Lesson before = lesson().hours(3).on(LocalDate.of(2026, 8, 30), 2).build();
      Lesson after = lesson().hours(3).on(LocalDate.of(2026, 9, 20), 2).build();
      verifier.verifyThat(rule(Rule.PART_TIME_PERIOD)).given(before, after, PERIOD).penalizesBy(2);
    }

    @Test
    void weekly_class_is_not_part_time() {
      Lesson weekly = lesson().hours(2).at(MONDAY, 1).build();
      verifier.verifyThat(rule(Rule.PART_TIME_PERIOD)).given(weekly, PERIOD).penalizesBy(0);
    }
  }

  @Nested
  class R9_PartTimeHoliday {
    @Test
    void class_on_a_holiday_penalizes() {
      Lesson holiday = lesson().hours(3).on(LocalDate.of(2026, 9, 7), 2).build();
      verifier.verifyThat(rule(Rule.PART_TIME_HOLIDAY)).given(holiday, PERIOD).penalizesBy(1);
    }

    @Test
    void class_on_a_sunday_penalizes() {
      Lesson sunday = lesson().hours(3).on(LocalDate.of(2026, 9, 6), 2).build();
      verifier.verifyThat(rule(Rule.PART_TIME_HOLIDAY)).given(sunday, PERIOD).penalizesBy(1);
    }

    @Test
    void the_days_around_a_holiday_and_saturday_are_fine() {
      Lesson saturday = lesson().hours(3).on(LocalDate.of(2026, 9, 5), 2).build();
      Lesson tuesday = lesson().hours(3).on(LocalDate.of(2026, 9, 8), 2).build();
      verifier
          .verifyThat(rule(Rule.PART_TIME_HOLIDAY))
          .given(saturday, tuesday, PERIOD)
          .penalizesBy(0);
    }

    @Test
    void the_holidays_are_never_candidates() {
      assertThat(PERIOD.teachingDates())
          .hasSize(17)
          .doesNotContain(LocalDate.of(2026, 9, 7), LocalDate.of(2026, 9, 6));
    }
  }

  @Nested
  class R9_PartTimeBlock {
    @Test
    void the_blocks_of_the_official_sheets_are_fine() {
      LocalDate day = LocalDate.of(2026, 9, 1);
      Lesson morning = lesson().hours(3).on(day, 2).build();
      Lesson noon = lesson().hours(2).on(day, 5).build();
      Lesson afternoon = lesson().hours(3).on(day, 8).build();
      Lesson evening = lesson().hours(2).on(day, 11).build();
      verifier
          .verifyThat(rule(Rule.PART_TIME_BLOCK))
          .given(morning, noon, afternoon, evening)
          .penalizesBy(0);
    }

    @Test
    void a_class_in_the_break_or_off_the_blocks_penalizes() {
      LocalDate day = LocalDate.of(2026, 9, 1);
      Lesson inBreak = lesson().hours(3).on(day, 7).build();
      Lesson early = lesson().hours(3).on(day, 1).build();
      verifier.verifyThat(rule(Rule.PART_TIME_BLOCK)).given(inBreak, early).penalizesBy(2);
    }

    @Test
    void blocks_end_at_11_00_and_17_00_and_skip_the_break() {
      assertThat(TimeGrid.hour(2).start()).isEqualTo(LocalTime.of(8, 15));
      assertThat(TimeGrid.hour(4).end()).isEqualTo(LocalTime.of(11, 0));
      assertThat(TimeGrid.hour(8).start()).isEqualTo(LocalTime.of(14, 15));
      assertThat(TimeGrid.hour(10).end()).isEqualTo(LocalTime.of(17, 0));
      assertThat(PERIOD.timeslots(3))
          .extracting(Timeslot::startHour)
          .containsOnly(2, 8)
          .doesNotContain(TimeGrid.PART_TIME_BREAK_HOUR);
    }
  }

  @Nested
  class R9_PartTimeClashes {
    @Test
    void part_time_and_full_time_class_of_one_teacher_on_the_same_weekday_clash() {
      Lesson fullTime = lesson().teacher(T1).groups(A).hours(2).at(TUESDAY, 3).build();
      Lesson partTime =
          lesson().teacher(T1).groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 1), 2).build();
      verifier.verifyThat(rule(Rule.TEACHER_CONFLICT)).given(fullTime, partTime).penalizesBy(1);
    }

    @Test
    void a_part_time_class_before_the_term_starts_does_not_meet_the_weekly_classes() {
      Lesson fullTime = lesson().teacher(T1).groups(A).hours(2).at(TUESDAY, 3).build();
      Lesson partTime =
          lesson().teacher(T1).groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 8), 2).build();
      partTime.setTermStart(LocalDate.of(2026, 9, 14));
      verifier.verifyThat(rule(Rule.TEACHER_CONFLICT)).given(fullTime, partTime).penalizesBy(0);
    }

    @Test
    void a_part_time_class_in_the_first_term_week_meets_the_weekly_class_of_that_week() {
      Lesson fullTime = lesson().teacher(T1).groups(A).hours(2).at(TUESDAY, 3).build();
      Lesson partTime =
          lesson().teacher(T1).groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 15), 2).build();
      partTime.setTermStart(LocalDate.of(2026, 9, 14));
      verifier.verifyThat(rule(Rule.TEACHER_CONFLICT)).given(fullTime, partTime).penalizesBy(1);
    }

    @Test
    void a_part_time_class_in_a_term_week_the_weekly_class_skips_does_not_meet_it() {
      Lesson evenWeeks =
          lesson()
              .teacher(T1)
              .groups(A)
              .hours(2)
              .weeks(WeekSet.fullTerm().evenWeeks())
              .at(TUESDAY, 3)
              .build();
      Lesson partTime =
          lesson().teacher(T1).groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 15), 2).build();
      partTime.setTermStart(LocalDate.of(2026, 9, 14));
      verifier.verifyThat(rule(Rule.TEACHER_CONFLICT)).given(evenWeeks, partTime).penalizesBy(0);
    }

    @Test
    void weekly_commitments_block_part_time_dates_from_the_term_start_only() {
      Teacher busy =
          LessonMother.blockedTeacher(
              new BlockedTime(TUESDAY, LocalTime.of(8, 0), LocalTime.of(11, 0), "съвет"));
      Lesson before =
          lesson().teacher(busy).groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 8), 2).build();
      Lesson inTerm =
          lesson().teacher(busy).groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 15), 2).build();
      before.setTermStart(LocalDate.of(2026, 9, 14));
      inTerm.setTermStart(LocalDate.of(2026, 9, 14));
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(before).penalizesBy(0);
      verifier.verifyThat(rule(Rule.TEACHER_UNAVAILABLE)).given(inTerm).penalizesBy(1);
    }

    @Test
    void part_time_class_on_another_weekday_or_hour_does_not_clash() {
      Lesson fullTime = lesson().teacher(T1).groups(A).hours(2).at(TUESDAY, 5).build();
      Lesson otherDay =
          lesson().teacher(T1).groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 2), 2).build();
      Lesson otherHour =
          lesson().teacher(T1).groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 1), 2).build();
      verifier
          .verifyThat(rule(Rule.TEACHER_CONFLICT))
          .given(fullTime, otherDay, otherHour)
          .penalizesBy(0);
    }

    @Test
    void part_time_classes_on_two_tuesdays_do_not_clash_but_on_one_date_do() {
      Lesson first =
          lesson()
              .teacher(T1)
              .groups(OTHER)
              .hours(3)
              .on(LocalDate.of(2026, 9, 1), 2)
              .in(HALL)
              .build();
      Lesson nextWeek =
          lesson()
              .teacher(T2)
              .groups(OTHER)
              .hours(3)
              .on(LocalDate.of(2026, 9, 8), 2)
              .in(HALL)
              .build();
      Lesson sameDate =
          lesson()
              .teacher(T1)
              .groups(B)
              .hours(3)
              .on(LocalDate.of(2026, 9, 1), 2)
              .in(HALL_2)
              .build();
      verifier
          .verifyThat(rule(Rule.TEACHER_CONFLICT))
          .given(first, nextWeek, sameDate)
          .penalizesBy(1);
      verifier.verifyThat(rule(Rule.ROOM_CONFLICT)).given(first, nextWeek).penalizesBy(0);
      verifier.verifyThat(rule(Rule.STUDENT_GROUP_CONFLICT)).given(first, nextWeek).penalizesBy(0);
    }

    @Test
    void hours_are_counted_per_date() {
      Lesson first = lesson().groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 1), 2).build();
      Lesson second = lesson().groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 1), 8).build();
      Lesson nextWeek = lesson().groups(OTHER).hours(3).on(LocalDate.of(2026, 9, 8), 2).build();
      verifier
          .verifyThat(rule(Rule.MAX_DAILY_HOURS))
          .given(DailyHoursLimits.DEFAULT, first, second, nextWeek)
          .penalizesBy(0);
    }
  }

  @Nested
  class R17_SingleClassDay {
    private final WeekSet odd = WeekSet.fullTerm().oddWeeks();
    private final WeekSet even = WeekSet.fullTerm().evenWeeks();

    private void penalizes(int times, Lesson... lessons) {
      verifier.verifyThat(rule(Rule.SINGLE_CLASS_DAY)).given((Object[]) lessons).penalizesBy(times);
    }

    @Test
    void a_day_with_one_class_penalizes_once_whatever_its_length() {
      penalizes(1, lesson().hours(3).at(MONDAY, 2).build());
    }

    @Test
    void a_day_with_two_classes_in_the_same_week_is_fine() {
      penalizes(0, lesson().at(MONDAY, 1).build(), lesson().at(MONDAY, 3).build());
    }

    @Test
    void a_day_without_classes_is_fine() {
      penalizes(0);
      // Monday is full; the empty Tuesday to Friday cost nothing
      penalizes(
          0,
          lesson().at(MONDAY, 1).build(),
          lesson().at(MONDAY, 3).build(),
          lesson().at(MONDAY, 5).build());
    }

    @Test
    void two_days_with_one_class_each_are_two_matches() {
      penalizes(2, lesson().at(MONDAY, 1).build(), lesson().at(TUESDAY, 1).build());
    }

    @Test
    void one_class_in_odd_and_another_in_even_weeks_is_one_match() {
      penalizes(
          1, lesson().weeks(odd).at(MONDAY, 1).build(), lesson().weeks(even).at(MONDAY, 3).build());
    }

    @Test
    void two_classes_every_week_and_a_third_in_odd_weeks_is_fine() {
      penalizes(
          0,
          lesson().at(MONDAY, 1).build(),
          lesson().at(MONDAY, 3).build(),
          lesson().weeks(odd).at(MONDAY, 5).build());
    }

    @Test
    void a_joined_class_after_the_own_term_does_not_count_for_the_subgroup() {
      Lesson joined =
          lesson()
              .groups(A, B)
              .weeks(WeekSet.range(11, 15))
              .shorterTerms(Map.of(A, 10))
              .at(MONDAY, 1)
              .build();
      // only 1б still has a class on that day
      penalizes(1, joined);
    }

    @Test
    void a_part_time_date_with_one_class_is_fine() {
      penalizes(0, lesson().hours(3).on(LocalDate.of(2026, 9, 1), 2).build());
    }

    @Test
    void a_joined_lecture_as_the_only_class_of_two_subgroups_is_two_matches() {
      penalizes(2, lesson().groups(A, B).at(MONDAY, 1).build());
    }

    @Test
    void sport_counts_as_a_class() {
      Lesson sport = lesson().type(LessonType.SPORT).at(MONDAY, 3).in(GYM).build();
      penalizes(0, lesson().at(MONDAY, 1).build(), sport);
      penalizes(1, sport);
    }

    @Test
    void a_class_with_a_time_but_no_room_counts() {
      Lesson noRoom = lesson().at(MONDAY, 1).build();
      noRoom.setRoom(null);
      penalizes(1, noRoom);
      penalizes(0, noRoom, lesson().at(MONDAY, 3).build());
    }
  }

  @Nested
  class R18_ShortNight {
    private final WeekSet odd = WeekSet.fullTerm().oddWeeks();
    private final WeekSet even = WeekSet.fullTerm().evenWeeks();
    private final Lesson evening = lesson().at(MONDAY, 11).build(); // 17:15–19:00
    private final Lesson morning = lesson().at(TUESDAY, 1).build();

    private void penalizes(int times, Lesson... lessons) {
      verifier.verifyThat(rule(Rule.SHORT_NIGHT)).given((Object[]) lessons).penalizesBy(times);
    }

    @Test
    void an_evening_until_19_00_or_later_before_a_start_at_7_15_penalizes_once() {
      penalizes(1, evening, morning);
      // 17:15–20:00 ends in hour 13
      penalizes(1, lesson().hours(3).at(MONDAY, 11).build(), morning);
    }

    @Test
    void an_evening_that_ends_before_19_00_is_fine() {
      penalizes(0, lesson().at(MONDAY, 9).build(), morning); // ends in hour 10, 17:00
      penalizes(0, lesson().hours(1).at(MONDAY, 11).build(), morning); // ends in hour 11, 18:00
    }

    @Test
    void a_start_at_8_15_or_later_is_fine() {
      penalizes(0, evening, lesson().hours(3).at(TUESDAY, 2).build());
      penalizes(0, evening, lesson().at(TUESDAY, 3).build());
    }

    @Test
    void one_end_of_the_night_alone_is_fine() {
      penalizes(0);
      penalizes(0, evening);
      penalizes(0, morning);
    }

    @Test
    void classes_that_never_meet_in_the_same_week_are_fine() {
      penalizes(
          0,
          lesson().weeks(odd).at(MONDAY, 11).build(),
          lesson().weeks(even).at(TUESDAY, 1).build());
    }

    @Test
    void classes_that_share_one_week_penalize() {
      penalizes(
          1,
          lesson().weeks(WeekSet.range(1, 7)).at(MONDAY, 11).build(),
          lesson().weeks(WeekSet.range(7, 15)).at(TUESDAY, 1).build());
    }

    @Test
    void several_classes_of_the_same_evening_and_morning_are_one_match() {
      penalizes(
          1,
          lesson().weeks(odd).at(MONDAY, 11).build(),
          lesson().weeks(even).at(MONDAY, 11).build(),
          lesson().weeks(odd).at(TUESDAY, 1).build(),
          lesson().weeks(even).at(TUESDAY, 1).build());
    }

    @Test
    void two_evenings_of_a_week_are_two_matches() {
      penalizes(
          2,
          evening,
          morning,
          lesson().at(WEDNESDAY, 11).build(),
          lesson().at(THURSDAY, 1).build());
    }

    @Test
    void only_days_that_follow_each_other_within_the_week_count() {
      penalizes(0, lesson().at(FRIDAY, 11).build(), lesson().at(MONDAY, 1).build());
      penalizes(0, evening, lesson().at(WEDNESDAY, 1).build());
      penalizes(0, evening, lesson().at(MONDAY, 1).build());
      penalizes(1, lesson().at(THURSDAY, 11).build(), lesson().at(FRIDAY, 1).build());
    }

    @Test
    void each_subgroup_with_both_classes_is_a_match() {
      penalizes(
          2,
          lesson().groups(A, B).at(MONDAY, 11).build(),
          lesson().groups(A, B).at(TUESDAY, 1).build());
      // only 1б has both
      penalizes(
          1,
          lesson().groups(A, B).at(MONDAY, 11).build(),
          lesson().groups(B).at(TUESDAY, 1).build());
    }

    @Test
    void an_evening_of_one_subgroup_and_a_morning_of_another_are_fine() {
      penalizes(
          0, lesson().groups(A).at(MONDAY, 11).build(), lesson().groups(B).at(TUESDAY, 1).build());
    }

    @Test
    void a_joined_class_after_the_own_term_does_not_count_for_the_subgroup() {
      Lesson joined =
          lesson()
              .groups(A, B)
              .weeks(WeekSet.range(11, 15))
              .shorterTerms(Map.of(A, 10))
              .at(MONDAY, 11)
              .build();
      penalizes(0, joined, lesson().groups(A).at(TUESDAY, 1).build());
      penalizes(1, joined, lesson().groups(B).at(TUESDAY, 1).build());
    }

    @Test
    void part_time_dates_are_fine() {
      LocalDate monday = LocalDate.of(2026, 8, 31);
      Lesson datedEvening = lesson().on(monday, 11).build();
      Lesson datedMorning = lesson().on(monday.plusDays(1), 1).build();
      penalizes(0, datedEvening, datedMorning);
      penalizes(0, datedEvening, morning);
      penalizes(0, evening, datedMorning);
    }

    @Test
    void sport_counts_in_the_evening_and_in_the_morning() {
      penalizes(1, lesson().type(LessonType.SPORT).at(MONDAY, 11).in(GYM).build(), morning);
      penalizes(1, evening, lesson().type(LessonType.SPORT).at(TUESDAY, 1).in(GYM).build());
    }

    @Test
    void classes_with_a_time_but_no_room_count() {
      evening.setRoom(null);
      morning.setRoom(null);
      penalizes(1, evening, morning);
    }
  }

  @Nested
  class R19_BuildingChange {
    private final Room tv = LAB; // 408 ТВ
    private final Lesson first = lesson().at(TUESDAY, 1).in(HALL).build(); // 608 Е, 7:15–9:00

    private void penalizes(int times, Lesson... lessons) {
      verifier.verifyThat(rule(Rule.BUILDING_CHANGE)).given((Object[]) lessons).penalizesBy(times);
    }

    /** A class of 1а at 9:15 in the other building with another teacher. */
    private LessonMother next() {
      return lesson().teacher(T2).at(TUESDAY, 3).in(tv);
    }

    @Test
    void two_classes_of_a_subgroup_in_two_buildings_cost_one() {
      Room room305 = new Room("305 ТВ", RoomType.SEMINAR_ROOM, 60, true, true, null);
      penalizes(1, first, next().in(room305).build());
      penalizes(1, next().build(), first);
    }

    @Test
    void two_rooms_of_one_building_are_fine() {
      penalizes(0, first, next().in(HALL_2).build());
      penalizes(0, first, next().in(HALL).build());
    }

    @Test
    void a_free_period_between_the_classes_is_fine() {
      penalizes(0, first, next().at(TUESDAY, 5).build());
    }

    @Test
    void lunch_between_the_classes_is_fine_and_other_starts_are_not() {
      Lesson beforeLunch = lesson().at(TUESDAY, 5).build();
      penalizes(0, beforeLunch, next().at(TUESDAY, 7).build());
      penalizes(1, lesson().at(TUESDAY, 7).build(), next().at(TUESDAY, 9).build());
      // 8:15–11:00 and then 11:15
      penalizes(1, lesson().hours(3).at(TUESDAY, 2).build(), next().at(TUESDAY, 5).build());
    }

    @Test
    void another_day_is_fine() {
      penalizes(0, first, next().at(WEDNESDAY, 3).build());
    }

    @Test
    void each_shared_subgroup_costs_one_and_the_same_teacher_one_more() {
      Lesson joined = lesson().groups(A, B).at(TUESDAY, 1).build();
      penalizes(2, joined, next().groups(A, B).build());
      penalizes(3, joined, next().teacher(T1).groups(A, B).build());
      // only 1б has both
      penalizes(1, joined, next().groups(B, OTHER).build());
    }

    @Test
    void a_teacher_with_classes_of_different_subgroups_costs_one() {
      penalizes(1, first, next().teacher(T1).groups(OTHER).build());
      penalizes(0, first, next().groups(OTHER).build());
    }

    @Test
    void classes_that_never_meet_in_the_same_week_are_fine() {
      WeekSet term = WeekSet.fullTerm();
      Lesson odd = lesson().weeks(term.oddWeeks()).at(TUESDAY, 1).build();
      penalizes(0, odd, next().teacher(T1).weeks(term.evenWeeks()).build());
      penalizes(1, odd, next().build());
    }

    @Test
    void a_pair_with_one_common_week_counts_once() {
      penalizes(
          1,
          lesson().weeks(WeekSet.range(1, 7)).at(TUESDAY, 1).build(),
          next().weeks(WeekSet.range(7, 15)).build());
    }

    @Test
    void a_joined_class_after_the_own_term_costs_nothing_for_the_subgroup() {
      Lesson joined =
          lesson()
              .groups(A, B)
              .weeks(WeekSet.range(11, 15))
              .shorterTerms(Map.of(A, 10))
              .at(TUESDAY, 1)
              .build();
      penalizes(0, joined, next().groups(A).build());
      penalizes(1, joined, next().groups(A, B).build());
    }

    @Test
    void the_sports_hall_has_no_building() {
      penalizes(0, first, next().type(LessonType.SPORT).in(GYM).build());
      penalizes(0, lesson().type(LessonType.SPORT).at(TUESDAY, 1).in(GYM).build(), next().build());
    }

    @Test
    void a_class_without_a_room_is_fine() {
      Lesson noRoom = next().build();
      noRoom.setRoom(null);
      penalizes(0, first, noRoom);
    }

    @Test
    void part_time_dates_are_fine() {
      LocalDate tuesday = LocalDate.of(2026, 9, 1);
      Lesson dated = lesson().on(tuesday, 1).build();
      Lesson datedNext = next().on(tuesday, 3).build();
      penalizes(0, dated, datedNext);
      penalizes(0, dated, next().build());
      penalizes(0, first, datedNext);
    }

    @Test
    void pinned_classes_count_like_others() {
      Lesson pinned = next().build();
      pinned.setPinned(true);
      penalizes(1, first, pinned);
    }
  }

  @Nested
  class R20_TeacherDailyHours {
    /** The limit of 8 hours; the rule reads it as a problem fact. */
    private final TeacherHoursLimit limit = TeacherHoursLimit.DEFAULT;

    private void penalizes(int hours, TeacherHoursLimit fact, List<Lesson> lessons) {
      List<Object> facts = new ArrayList<>(lessons);
      facts.add(fact);
      verifier.verifyThat(rule(Rule.TEACHER_DAILY_HOURS)).given(facts.toArray()).penalizesBy(hours);
    }

    private void penalizes(int hours, List<Lesson> lessons, Lesson... more) {
      List<Lesson> all = new ArrayList<>(lessons);
      all.addAll(List.of(more));
      penalizes(hours, limit, all);
    }

    /** Wednesday, that many classes of two hours from 7:15 on. */
    private List<Lesson> classes(int count) {
      List<Lesson> lessons = new ArrayList<>();
      for (int i = 0; i < count; i++) {
        lessons.add(lesson().at(WEDNESDAY, 1 + 2 * i).build());
      }
      return lessons;
    }

    @Test
    void eight_hours_are_fine() {
      penalizes(0, classes(4));
    }

    @Test
    void each_hour_above_eight_costs_one() {
      penalizes(1, classes(4), lesson().hours(1).at(WEDNESDAY, 9).build());
      penalizes(2, classes(5));
    }

    @Test
    void the_match_names_teacher_day_hours_and_limit() {
      List<Object> facts = new ArrayList<>(classes(5));
      facts.add(limit);
      verifier
          .verifyThat(rule(Rule.TEACHER_DAILY_HOURS))
          .given(facts.toArray())
          .justifiesWithExactly(
              new TeacherDailyHoursMatch(T1, new CalendarDay(WEDNESDAY, null), 10, 8));
    }

    @Test
    void classes_at_the_same_time_count_once() {
      penalizes(0, classes(4), lesson().groups(B).in(HALL_2).at(WEDNESDAY, 7).build());
    }

    @Test
    void odd_and_even_weeks_are_counted_apart() {
      WeekSet odd = WeekSet.fullTerm().oddWeeks();
      WeekSet even = WeekSet.fullTerm().evenWeeks();
      // 6 hours in every week and 4 more in odd ones
      penalizes(
          2,
          classes(3),
          lesson().weeks(odd).at(WEDNESDAY, 7).build(),
          lesson().weeks(odd).at(WEDNESDAY, 9).build());
      // 10 different hours, but 8 in each week
      penalizes(
          0,
          classes(3),
          lesson().weeks(odd).at(WEDNESDAY, 7).build(),
          lesson().weeks(even).at(WEDNESDAY, 9).build());
    }

    @Test
    void the_shorter_term_of_a_joined_subgroup_changes_nothing() {
      Lesson joined = lesson().groups(A, B).shorterTerms(Map.of(A, 10)).at(WEDNESDAY, 9).build();
      penalizes(2, classes(4), joined);
    }

    @Test
    void teachers_and_days_are_counted_apart() {
      List<Lesson> others = new ArrayList<>();
      for (int hour : new int[] {1, 7, 9}) {
        others.add(lesson().teacher(T2).in(HALL_2).at(WEDNESDAY, hour).build());
        others.add(lesson().at(THURSDAY, hour).build());
      }
      penalizes(0, classes(3), others.toArray(Lesson[]::new));
    }

    @Test
    void part_time_dates_are_fine() {
      LocalDate wednesday = LocalDate.of(2026, 9, 2);
      List<Lesson> dated = new ArrayList<>();
      for (int hour = 1; hour <= 9; hour += 2) {
        dated.add(lesson().on(wednesday, hour).build());
      }
      penalizes(0, dated);
      penalizes(0, classes(4), dated.toArray(Lesson[]::new));
    }

    @Test
    void a_class_without_a_room_counts() {
      Lesson noRoom = lesson().at(WEDNESDAY, 9).build();
      noRoom.setRoom(null);
      penalizes(2, classes(4), noRoom);
    }

    @Test
    void pinned_classes_count_like_others() {
      Lesson pinned = lesson().at(WEDNESDAY, 9).build();
      pinned.setPinned(true);
      penalizes(2, classes(4), pinned);
    }

    @Test
    void another_limit_counts_from_there() {
      penalizes(2, new TeacherHoursLimit(6), classes(4));
    }
  }
}
