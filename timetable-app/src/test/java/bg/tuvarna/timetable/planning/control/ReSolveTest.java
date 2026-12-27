package bg.tuvarna.timetable.planning.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.OTHER;
import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import ai.timefold.solver.core.api.solver.SolverFactory;
import ai.timefold.solver.core.config.solver.SolverConfig;
import bg.tuvarna.timetable.planning.entity.Assignment;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonChange;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Rule;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableDiff;
import bg.tuvarna.timetable.planning.entity.ViolationSummary;
import java.time.DayOfWeek;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.parallel.Execution;
import org.junit.jupiter.api.parallel.ExecutionMode;

/** Re-solving from an existing timetable with pinned classes (F2, R15), with the real solver. */
@Execution(ExecutionMode.CONCURRENT) // next to the component tests, one core each (#196)
class ReSolveTest {

  private static final List<Room> ROOMS = List.of(HALL, HALL_2);
  private static final ConstraintWeights WEIGHTS =
      new ConstraintWeights(
          Map.of(
              "lectures-only-day", new ConstraintWeights.Setting(Rule.Level.SOFT, 20),
              "sport-last", new ConstraintWeights.Setting(Rule.Level.SOFT, 20),
              "student-gaps", new ConstraintWeights.Setting(Rule.Level.SOFT, 2),
              "keep-placement", new ConstraintWeights.Setting(Rule.Level.SOFT, 10)));

  @Test
  void pinned_classes_have_the_same_time_and_room_after_solving() {
    List<LessonSpec> specs = smallSpecs();
    // Friday at 17:15 in the second hall: a poor place the solver would leave if it could.
    List<Assignment> start =
        List.of(
            new Assignment(specs.get(0).id(), DayOfWeek.FRIDAY, 9, HALL_2.id(), true),
            new Assignment(specs.get(1).id(), DayOfWeek.WEDNESDAY, 7, HALL.id(), true),
            new Assignment(specs.get(2).id(), DayOfWeek.FRIDAY, 1, HALL.id(), false));
    Timetable problem = build(specs);
    Assignments.startFrom(problem, start);

    Timetable solved = solve(problem, 2);

    Map<String, Lesson> byId = byId(solved);
    assertPlaced(byId.get(specs.get(0).id()), DayOfWeek.FRIDAY, 9, HALL_2);
    assertPlaced(byId.get(specs.get(1).id()), DayOfWeek.WEDNESDAY, 7, HALL);
    assertThat(byId.get(specs.get(0).id()).isPinned()).isTrue();
    assertThat(Assignments.of(solved))
        .filteredOn(Assignment::pinned)
        .extracting(Assignment::lessonId)
        .containsExactlyInAnyOrder(specs.get(0).id(), specs.get(1).id());
  }

  @Test
  void a_pinned_class_that_breaks_a_hard_rule_is_reported_not_moved() {
    List<LessonSpec> specs = smallSpecs();
    // Two classes of the same teacher pinned at the same time: a teacher conflict (R10).
    List<Assignment> start =
        List.of(
            new Assignment(specs.get(0).id(), DayOfWeek.MONDAY, 3, HALL.id(), true),
            new Assignment(specs.get(3).id(), DayOfWeek.MONDAY, 3, HALL_2.id(), true));
    assertThat(specs.get(0).teacher()).isEqualTo(specs.get(3).teacher());
    Timetable problem = build(specs);
    Assignments.startFrom(problem, start);

    Timetable solved = solve(problem, 2);

    Map<String, Lesson> byId = byId(solved);
    assertPlaced(byId.get(specs.get(0).id()), DayOfWeek.MONDAY, 3, HALL);
    assertPlaced(byId.get(specs.get(3).id()), DayOfWeek.MONDAY, 3, HALL_2);
    HardSoftScore score = solved.getScore();
    assertThat(score).isNotNull();
    assertThat(score.hardScore()).isNegative();
    List<ViolationSummary> violations =
        ViolationExplainer.explain(solutionManager().analyze(solved));
    assertThat(violations)
        .filteredOn(ViolationSummary::hard)
        .extracting(ViolationSummary::rule)
        .contains(Rule.TEACHER_CONFLICT);
  }

  @Test
  void without_changes_solving_again_moves_almost_nothing() {
    List<LessonSpec> specs = mediumSpecs();
    Timetable first = solve(build(specs), 3);
    assertThat(first.getScore()).isNotNull();
    assertThat(first.getScore().isFeasible()).isTrue();
    List<Assignment> stored = Assignments.of(first);

    Timetable again = build(specs);
    int applied = Assignments.startFrom(again, stored);
    Timetable solved = solve(again, 2);

    assertThat(applied).isEqualTo(specs.size());
    assertThat(Assignments.moved(solved)).isLessThanOrEqualTo(specs.size() / 20);
    assertThat(solved.getScore()).isNotNull();
    assertThat(solved.getScore().isFeasible()).isTrue();
  }

  @Test
  void the_moved_lines_of_the_comparison_equal_the_moved_count_of_the_re_solve() {
    List<LessonSpec> specs = smallSpecs();
    // Every class placed on a valid place, the first pinned; the fourth has the same teacher at
    // the same time, so the solver has to move it (R10).
    List<Assignment> start = new ArrayList<>();
    for (int i = 0; i < specs.size(); i++) {
      start.add(
          new Assignment(
              specs.get(i).id(),
              DayOfWeek.FRIDAY,
              1 + 2 * i,
              (i % 2 == 0 ? HALL : HALL_2).id(),
              i == 0));
    }
    start.set(3, new Assignment(specs.get(3).id(), DayOfWeek.FRIDAY, 1, HALL_2.id(), false));
    Timetable problem = build(specs);
    assertThat(Assignments.startFrom(problem, start)).isEqualTo(specs.size());

    Timetable solved = solve(problem, 2);
    Timetable source = build(specs);
    Assignments.apply(source, start);
    TimetableDiff diff = TimetableChanges.compare(source, solved, UUID.randomUUID());

    assertThat(Assignments.moved(solved)).isPositive();
    assertThat(diff.lines())
        .filteredOn(line -> line.kind() == LessonChange.Kind.MOVED)
        .hasSize(Assignments.moved(solved));
    assertThat(diff.lines()).hasSize(Assignments.moved(solved));
  }

  /** Six two-hour lectures: four of T1 for group A, two of T2 for groups B and OTHER. */
  private static List<LessonSpec> smallSpecs() {
    List<LessonSpec> specs = new ArrayList<>();
    specs.add(lesson().teacher(T1).groups(A).subject("Алгоритми").spec());
    specs.add(lesson().teacher(T2).groups(B).subject("Бази данни").spec());
    specs.add(lesson().teacher(T2).groups(OTHER).subject("Мрежи").spec());
    specs.add(lesson().teacher(T1).groups(B).subject("Операционни системи").spec());
    specs.add(lesson().teacher(T1).groups(A).subject("Математика").spec());
    specs.add(lesson().teacher(T1).groups(A).subject("Физика").spec());
    return specs;
  }

  /** Thirty lectures: every pair of three teachers and three groups, three or four times. */
  private static List<LessonSpec> mediumSpecs() {
    Teacher third = new Teacher("t3", "ПРОФ ТРЕТИ ПРЕПОДАВАТЕЛ", "СИТ", List.of());
    List<Teacher> teachers = List.of(T1, T2, third);
    List<StudentGroup> groups = List.of(A, B, OTHER);
    List<LessonSpec> specs = new ArrayList<>();
    for (int i = 0; i < 30; i++) {
      specs.add(
          lesson()
              .teacher(teachers.get(i % 3))
              .groups(groups.get((i / 3) % 3))
              .subject("Дисциплина " + i)
              .spec());
    }
    return specs;
  }

  private static Timetable build(List<LessonSpec> specs) {
    return ProblemBuilder.build(specs, List.of(T1, T2), ROOMS, WEIGHTS.overrides());
  }

  private static Timetable solve(Timetable problem, int seconds) {
    return SolverFactory.<Timetable>create(
            SolverConfig.createFromXmlResource("solverConfig.xml")
                .withTerminationSpentLimit(Duration.ofSeconds(seconds)))
        .buildSolver()
        .solve(problem);
  }

  private static SolutionManager<Timetable, HardSoftScore> solutionManager() {
    return SolutionManager.create(
        SolverFactory.<Timetable>create(SolverConfig.createFromXmlResource("solverConfig.xml")));
  }

  private static Map<String, Lesson> byId(Timetable timetable) {
    return timetable.getLessons().stream()
        .collect(Collectors.toMap(Lesson::getId, Function.identity()));
  }

  private static void assertPlaced(Lesson lesson, DayOfWeek day, int startHour, Room room) {
    assertThat(lesson.getTimeslot()).isNotNull();
    assertThat(lesson.getDay()).isEqualTo(day);
    assertThat(lesson.getStartHour()).isEqualTo(startHour);
    assertThat(lesson.getRoom()).isEqualTo(room);
  }
}
