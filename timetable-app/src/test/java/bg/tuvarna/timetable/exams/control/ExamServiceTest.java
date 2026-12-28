package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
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
}
