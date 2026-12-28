package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.parallel.Execution;
import org.junit.jupiter.api.parallel.ExecutionMode;

/**
 * The official winter session 2026/2027 solved with the real solver configuration and the default
 * gaps (Q006). Slow: each test runs the solver for its full time limit.
 */
@Tag("solve")
@Execution(ExecutionMode.CONCURRENT) // next to the other tests, one core each (#196)
class OfficialExamSessionSolveTest {

  @Test
  void full_time_session_solves_to_zero_hard_within_60_seconds_with_4_days_between_exams() {
    ExamService service = ExamSolveFixtures.service();
    ExamSchedule solved =
        service.solve(
            OfficialExams.fullTimeRegular(ExamSolveFixtures.official()),
            Fixtures.rooms(),
            Duration.ofSeconds(60));

    assertThat(solved.getExams()).hasSize(438);
    assertThat(solved.getScore()).isNotNull();
    assertThat(solved.getScore().hardScore()).isZero();
    assertThat(service.explain(solved)).noneMatch(v -> v.hard());
    assertThat(shortestGroupGap(solved.getExams())).isGreaterThanOrEqualTo(4);
  }

  @Test
  void full_time_resits_per_teacher_solve_to_zero_hard() {
    ExamService service = ExamSolveFixtures.service();
    ExamSchedule solved =
        service.solve(
            OfficialExams.fullTimeResit(ExamSolveFixtures.official()),
            Fixtures.rooms(),
            Duration.ofSeconds(20));

    assertThat(solved.getScore()).isNotNull();
    assertThat(solved.getScore().hardScore()).isZero();
    assertThat(solved.getExams())
        .allSatisfy(exam -> {
          assertThat(exam.getSlot()).isNotNull();
          assertThat(exam.getRoom()).isNotNull();
        });
  }

  /** Fewest days between two exams that share students, sittings counted once. */
  static int shortestGroupGap(List<Exam> exams) {
    int shortest = Integer.MAX_VALUE;
    for (int i = 0; i < exams.size(); i++) {
      for (int j = i + 1; j < exams.size(); j++) {
        Exam a = exams.get(i);
        Exam b = exams.get(j);
        if (!a.getSitting().equals(b.getSitting()) && a.sharesStudentsWith(b)) {
          shortest = Math.min(shortest, Math.abs(a.assignedSlot().daysTo(b.assignedSlot())));
        }
      }
    }
    return shortest;
  }
}
