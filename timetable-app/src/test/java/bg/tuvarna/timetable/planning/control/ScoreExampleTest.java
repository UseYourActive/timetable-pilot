package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static java.time.DayOfWeek.MONDAY;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.config.solver.SolverConfig;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * The small example of thesis section 4.3: one Monday of two subgroups, scored with the weight of
 * R13 from application.properties (2 per idle hour): at the start, after one change move, after one
 * swap move and after three change moves or two exchanges of times of the solver.
 */
class ScoreExampleTest {

  private static final SolutionManager<Timetable, HardSoftScore> SOLUTIONS =
      SolutionManager.create(
          SolverFactory.create(
              new SolverConfig()
                  .withSolutionClass(Timetable.class)
                  .withEntityClasses(Lesson.class)
                  .withConstraintProviderClass(TimetableConstraintProvider.class)));

  private static final ConstraintWeights WEIGHTS =
      new ConstraintWeights(
          Map.of("student-gaps", new ConstraintWeights.Setting(Rule.Level.SOFT, 2)));

  private final Lesson lecture = lesson().teacher(T1).groups(A, B).in(HALL).at(MONDAY, 1).build();
  private final Lesson labA =
      lesson().type(LessonType.LAB).teacher(T2).groups(A).in(LAB).at(MONDAY, 3).build();
  private final Lesson labB =
      lesson().type(LessonType.LAB).teacher(T2).groups(B).in(LAB).at(MONDAY, 5).build();

  private HardSoftScore score() {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(HALL, LAB),
            List.of(A, B),
            List.of(T1, T2),
            new ArrayList<>(List.of(lecture, labA, labB)),
            WEIGHTS.overrides());
    return SOLUTIONS.update(timetable);
  }

  @Test
  void the_start_costs_two_idle_hours_of_subgroup_b() {
    // 1б: lecture in hours 1-2, lab in hours 5-6, so hours 3 and 4 are idle: 2 x 2 = -4soft.
    // 1а goes from 608 Е straight to 408 ТВ: R19, weight 1, so -1soft more.
    assertThat(score()).isEqualTo(HardSoftScore.of(0, -5));
  }

  @Test
  void moving_the_lab_of_b_next_to_the_lecture_clashes_with_the_lab_of_a() {
    labB.setTimeslot(new Timeslot(MONDAY, 3));
    // The gap is gone, but T2 and room 408 ТВ are used twice in hours 3-4 (R10 twice).
    // Both subgroups go from 608 Е straight to 408 ТВ (R19): 2 x 1 = -2soft.
    assertThat(score()).isEqualTo(HardSoftScore.of(-2, -2));
    assertThat(score()).isLessThan(HardSoftScore.of(0, -5));
  }

  @Test
  void swapping_the_two_labs_only_moves_the_gap_to_subgroup_a() {
    labA.setTimeslot(new Timeslot(MONDAY, 5));
    labB.setTimeslot(new Timeslot(MONDAY, 3));
    // The gap costs 2 x 2 and the change of building of 1б (R19) one.
    assertThat(score()).isEqualTo(HardSoftScore.of(0, -5));
  }

  @Test
  void the_lab_of_b_before_the_lecture_moves_the_gap_to_the_teacher() {
    // Not one move: three change moves, one per lesson.
    // 1б: lab 1-2, lecture 3-4; 1а: lecture 3-4, lab 5-6. No subgroup waits and no clash.
    lecture.setTimeslot(new Timeslot(MONDAY, 3));
    labA.setTimeslot(new Timeslot(MONDAY, 5));
    labB.setTimeslot(new Timeslot(MONDAY, 1));
    // T2 idles in hours 3-4: teacher-gaps, weight 1, so -2soft. 1б goes from 408 ТВ to 608 Е and
    // 1а from 608 Е to 408 ТВ (R19): -2soft more. Together better than the -5soft of the start.
    assertThat(score()).isEqualTo(HardSoftScore.of(0, -4));
    assertThat(score()).isGreaterThan(HardSoftScore.of(0, -5));
  }

  @Test
  void two_exchanges_of_times_reach_the_same_position_without_a_worse_one() {
    // NextToMoveFactory exchanges the times and each class keeps its room.
    exchangeTimes(lecture, labB);
    // 1б waits two hours (2 x 2) and 1а goes from 408 ТВ to 608 Е (R19, 1).
    assertThat(score()).isEqualTo(HardSoftScore.of(0, -5));

    exchangeTimes(lecture, labA);
    assertThat(lecture.getTimeslot()).isEqualTo(new Timeslot(MONDAY, 3));
    assertThat(labA.getTimeslot()).isEqualTo(new Timeslot(MONDAY, 5));
    assertThat(labB.getTimeslot()).isEqualTo(new Timeslot(MONDAY, 1));
    // The position of the test above: T2 waits two hours (2 x 1) and two changes of building (2).
    assertThat(score()).isEqualTo(HardSoftScore.of(0, -4));
  }

  private static void exchangeTimes(Lesson first, Lesson second) {
    Timeslot time = first.getTimeslot();
    first.setTimeslot(second.getTimeslot());
    second.setTimeslot(time);
  }
}
