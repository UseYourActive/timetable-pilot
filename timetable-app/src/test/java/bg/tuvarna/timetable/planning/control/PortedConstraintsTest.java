package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static java.time.DayOfWeek.TUESDAY;

import ai.timefold.solver.test.api.score.stream.ConstraintVerifier;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.LocalTime;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/**
 * The ConstraintVerifier tests of the previous prototype
 * (docs/reference/old-timetable-generator.xml), ported to the new grid: gaps are counted in
 * academic hours instead of minutes.
 */
class PortedConstraintsTest {

  private final ConstraintVerifier<TimetableConstraintProvider, Timetable> verifier =
      ConstraintVerifier.build(new TimetableConstraintProvider(), Timetable.class, Lesson.class);

  private static final WeekSet ODD = WeekSet.fullTerm().oddWeeks();
  private static final WeekSet EVEN = WeekSet.fullTerm().evenWeeks();

  @Nested
  class RoomConflict {
    @Test
    void same_slot_same_room_penalizes() {
      Lesson a = lesson().teacher(T1).groups(A).in(HALL).build();
      Lesson b = lesson().teacher(T2).groups(B).in(HALL).build();
      verifier.verifyThat(TimetableConstraintProvider::roomConflict).given(a, b).penalizesBy(1);
    }

    @Test
    void different_room_does_not_penalize() {
      Lesson a = lesson().teacher(T1).groups(A).in(HALL).build();
      Lesson b = lesson().teacher(T2).groups(B).in(HALL_2).build();
      verifier.verifyThat(TimetableConstraintProvider::roomConflict).given(a, b).penalizesBy(0);
    }

    @Test
    void odd_vs_even_week_does_not_penalize() {
      Lesson a = lesson().teacher(T1).groups(A).weeks(ODD).in(HALL).build();
      Lesson b = lesson().teacher(T2).groups(B).weeks(EVEN).in(HALL).build();
      verifier.verifyThat(TimetableConstraintProvider::roomConflict).given(a, b).penalizesBy(0);
    }
  }

  @Nested
  class TeacherConflict {
    @Test
    void same_slot_same_teacher_penalizes() {
      Lesson a = lesson().teacher(T1).groups(A).in(HALL).build();
      Lesson b = lesson().teacher(T1).groups(B).in(HALL_2).build();
      verifier.verifyThat(TimetableConstraintProvider::teacherConflict).given(a, b).penalizesBy(1);
    }

    @Test
    void different_teacher_does_not_penalize() {
      Lesson a = lesson().teacher(T1).groups(A).in(HALL).build();
      Lesson b = lesson().teacher(T2).groups(B).in(HALL_2).build();
      verifier.verifyThat(TimetableConstraintProvider::teacherConflict).given(a, b).penalizesBy(0);
    }
  }

  @Nested
  class StudentGroupConflict {
    @Test
    void same_slot_overlapping_groups_penalizes() {
      Lesson a = lesson().teacher(T1).groups(A, B).in(HALL).build();
      Lesson b = lesson().teacher(T2).groups(A).in(LAB).build();
      verifier
          .verifyThat(TimetableConstraintProvider::studentGroupConflict)
          .given(a, b)
          .penalizesBy(1);
    }

    @Test
    void disjoint_groups_do_not_penalize() {
      Lesson a = lesson().teacher(T1).groups(A).in(LAB).build();
      Lesson b = lesson().teacher(T2).groups(B).in(HALL).build();
      verifier
          .verifyThat(TimetableConstraintProvider::studentGroupConflict)
          .given(a, b)
          .penalizesBy(0);
    }

    @Test
    void odd_vs_even_week_does_not_penalize() {
      Lesson a = lesson().teacher(T1).groups(A).weeks(ODD).in(LAB).build();
      Lesson b = lesson().teacher(T2).groups(A).weeks(EVEN).in(HALL).build();
      verifier
          .verifyThat(TimetableConstraintProvider::studentGroupConflict)
          .given(a, b)
          .penalizesBy(0);
    }
  }

  @Nested
  class TeacherUnavailable {
    private final Teacher busy =
        LessonMother.blockedTeacher(
            new BlockedTime(MONDAY, LocalTime.of(7, 15), LocalTime.of(9, 0), "Съвет"));

    @Test
    void lesson_in_busy_slot_penalizes() {
      Lesson a = lesson().teacher(busy).at(MONDAY, 1).build();
      verifier.verifyThat(TimetableConstraintProvider::teacherUnavailable).given(a).penalizesBy(1);
    }

    @Test
    void lesson_in_free_slot_does_not_penalize() {
      Lesson a = lesson().teacher(busy).at(MONDAY, 3).build();
      verifier.verifyThat(TimetableConstraintProvider::teacherUnavailable).given(a).penalizesBy(0);
    }
  }

  @Nested
  class RoomCapacity {
    @Test
    void too_small_penalizes() {
      Lesson a = lesson().students(45).in(LAB).build();
      verifier.verifyThat(TimetableConstraintProvider::roomCapacity).given(a).penalizesBy(1);
    }

    @Test
    void fits_does_not_penalize() {
      Lesson a = lesson().students(30).in(LAB).build();
      verifier.verifyThat(TimetableConstraintProvider::roomCapacity).given(a).penalizesBy(0);
    }
  }

  @Nested
  class RoomTypeConstraint {
    @Test
    void wrong_type_penalizes() {
      Lesson a = lesson().requires(RoomType.COMPUTER_LAB).in(HALL).build();
      verifier.verifyThat(TimetableConstraintProvider::roomType).given(a).penalizesBy(1);
    }

    @Test
    void correct_type_does_not_penalize() {
      Lesson a = lesson().requires(RoomType.COMPUTER_LAB).in(LAB).build();
      verifier.verifyThat(TimetableConstraintProvider::roomType).given(a).penalizesBy(0);
    }

    @Test
    void no_required_type_does_not_penalize() {
      Lesson a = lesson().allowedRooms("608 Е").in(HALL).build();
      verifier.verifyThat(TimetableConstraintProvider::roomType).given(a).penalizesBy(0);
    }
  }

  @Nested
  class TeacherDayGaps {
    @Test
    void gap_between_lessons_penalizes_by_hours() {
      // hours 1-2 (7:15-9:00) and 5-6 (11:15-12:45): hours 3 and 4 are idle
      Lesson a = lesson().teacher(T1).at(MONDAY, 1).build();
      Lesson b = lesson().teacher(T1).at(MONDAY, 5).build();
      verifier.verifyThat(TimetableConstraintProvider::teacherGaps).given(a, b).penalizesBy(2);
    }

    @Test
    void back_to_back_does_not_penalize() {
      Lesson a = lesson().teacher(T1).at(MONDAY, 1).build();
      Lesson b = lesson().teacher(T1).at(MONDAY, 3).build();
      verifier.verifyThat(TimetableConstraintProvider::teacherGaps).given(a, b).penalizesBy(0);
    }

    @Test
    void different_days_do_not_penalize() {
      Lesson a = lesson().teacher(T1).at(MONDAY, 1).build();
      Lesson b = lesson().teacher(T1).at(TUESDAY, 9).build();
      verifier.verifyThat(TimetableConstraintProvider::teacherGaps).given(a, b).penalizesBy(0);
    }
  }

  @Nested
  class StudentGroupDayGaps {
    @Test
    void gap_for_subgroup_penalizes_by_hours() {
      Lesson a = lesson().groups(A).in(LAB).at(MONDAY, 1).build();
      Lesson b = lesson().teacher(T2).groups(A).in(LAB).at(MONDAY, 5).build();
      verifier.verifyThat(TimetableConstraintProvider::studentGaps).given(a, b).penalizesBy(2);
    }

    @Test
    void back_to_back_does_not_penalize() {
      Lesson a = lesson().groups(A).in(LAB).at(MONDAY, 1).build();
      Lesson b = lesson().teacher(T2).groups(A).in(LAB).at(MONDAY, 3).build();
      verifier.verifyThat(TimetableConstraintProvider::studentGaps).given(a, b).penalizesBy(0);
    }
  }
}
