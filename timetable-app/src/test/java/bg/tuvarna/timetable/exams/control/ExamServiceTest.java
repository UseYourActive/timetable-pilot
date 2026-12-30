package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.GroupInput;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamPlacement;
import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.planning.entity.Room;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.parallel.Execution;
import org.junit.jupiter.api.parallel.ExecutionMode;

/** Solving the synthetic example with the real solver configuration (Q006). */
@Tag("solve")
@Execution(ExecutionMode.CONCURRENT) // next to the other tests, one core each (#196)
class ExamServiceTest {

  @Test
  void synthetic_session_has_no_hard_violations() {
    ExamService service = ExamSolveFixtures.service();
    ExamSchedule solved =
        service.solve(ExamSolveFixtures.synthetic(), Fixtures.rooms(), Duration.ofSeconds(30));

    assertThat(solved.getScore()).isNotNull();
    assertThat(solved.getScore().hardScore()).isZero();
    assertThat(solved.getExams())
        .allSatisfy(exam -> {
          assertThat(exam.getSlot()).isNotNull();
          assertThat(exam.getRoom()).isNotNull();
        });
    assertThat(service.explain(solved)).noneMatch(v -> v.hard());
    Exam fixed = solved.getExams().stream().filter(Exam::isPinned).findFirst().orElseThrow();
    assertThat(fixed.assignedSlot().date()).isEqualTo(LocalDate.of(2027, 1, 27));
    assertThat(fixed.assignedSlot().start()).isEqualTo(LocalTime.of(8, 0));
    assertThat(fixed.assignedRoom().id()).isEqualTo("517 Е");
  }

  /** Exams of one hour with a lecture in the first hall, solved for two seconds. */
  private static ExamSchedule solveNextToALecture(ExamService service, Exam... exams) {
    ExamSchedule problem =
        new ExamSchedule(
            ExamMother.fullTime(4, 1),
            List.of(ExamMother.slot(0, 9)),
            List.of(ExamMother.HALL, ExamMother.HALL_2, ExamMother.LAB),
            List.of(exams),
            ExamSolveFixtures.defaultWeights().overrides());
    problem.setWeeklyClasses(
        List.of(ExamMother.weekly(0, LocalTime.of(9, 15), LocalTime.of(11, 0), ExamMother.HALL)));
    return service.solve(problem, Duration.ofSeconds(2));
  }

  @Test
  void an_exam_takes_the_only_room_without_a_weekly_class() {
    ExamService service = ExamSolveFixtures.service();
    Exam free = ExamMother.exam("a").at(0, 9).build().place(null, null, false);

    ExamSchedule solved = solveNextToALecture(service, free);

    assertThat(solved.getScore()).isNotNull();
    assertThat(solved.getScore().hardScore()).isZero();
    assertThat(solved.getExams().getFirst().assignedRoom()).isEqualTo(ExamMother.HALL_2);
  }

  @Test
  void an_exam_fixed_in_an_occupied_room_stays_there_and_the_explanation_names_the_rule() {
    ExamService service = ExamSolveFixtures.service();
    Exam fixed = ExamMother.exam("a").at(0, 9).in(ExamMother.HALL).pinned().build();

    ExamSchedule solved = solveNextToALecture(service, fixed);

    assertThat(solved.getExams().getFirst().assignedRoom()).isEqualTo(ExamMother.HALL);
    assertThat(service.explain(solved))
        .singleElement()
        .satisfies(violation -> {
          assertThat(violation.rule()).isEqualTo(ExamRule.ROOM_WEEKLY_CLASS);
          assertThat(violation.rule().specRule()).isEqualTo("E17");
          assertThat(violation.hard()).isTrue();
        });
  }

  private static ExamInput input(String id, String group, String teacher, String sitting) {
    return new ExamInput(
        id,
        "Дисциплина " + id,
        List.of(new GroupInput("СИТ", 2, null, group, null)),
        List.of(teacher),
        20,
        null,
        null,
        null,
        null,
        sitting,
        null,
        null,
        null);
  }

  @Test
  void after_a_day_is_closed_only_its_exams_get_another_date_or_hour() {
    // Four groups with an exam each on four days; the two parts of a sitting are on the third day.
    LocalDate monday = ExamMother.MONDAY;
    LocalDate closed = monday.plusDays(2);
    ExamSessionInput session =
        new ExamSessionInput(
            true,
            new ExamSessionInput.Session(
                ExamKind.REGULAR,
                StudyForm.FULL_TIME,
                2026,
                "ZIMEN",
                monday,
                monday.plusDays(11),
                null,
                null,
                null),
            null,
            List.of(
                input("a", "1", "T1", null),
                input("b", "2", "T2", null),
                input("c1", "3", "T3", "c"),
                input("c2", "4", "T3", "c"),
                input("d", "1", "T1", null)),
            null);
    ExamService service = ExamSolveFixtures.service();
    List<Room> rooms = List.of(ExamMother.HALL, ExamMother.HALL_2, ExamMother.LAB);
    LocalTime nine = LocalTime.of(9, 0);
    List<ExamPlacement> old =
        List.of(
            new ExamPlacement("a", monday, nine, ExamMother.HALL.id()),
            new ExamPlacement("b", monday.plusDays(1), nine, ExamMother.HALL.id()),
            new ExamPlacement("c1", closed, nine, ExamMother.HALL.id()),
            new ExamPlacement("c2", closed, nine, ExamMother.HALL_2.id()),
            new ExamPlacement("d", monday.plusDays(8), nine, ExamMother.HALL.id()));

    ExamSchedule problem = service.problem(session.closedAlsoOn(List.of(closed)), rooms);
    ExamPlacements.startFrom(problem, old);
    ExamSchedule solved = service.solve(problem, Duration.ofSeconds(2));

    assertThat(solved.getScore()).isEqualTo(HardSoftScore.ZERO);
    List<ExamPlacement> now = ExamPlacements.of(solved);
    assertThat(now).hasSize(5).contains(old.get(0), old.get(1), old.get(4));
    ExamPlacement first = now.get(2);
    ExamPlacement second = now.get(3);
    assertThat(first.examId()).isEqualTo("c1");
    assertThat(first.date()).isNotEqualTo(closed).isEqualTo(second.date());
    assertThat(first.start()).isEqualTo(second.start());
    assertThat(first.roomId()).isNotEqualTo(second.roomId());
    assertThat(ExamPlacements.moved(solved)).isEqualTo(2);
  }
}
