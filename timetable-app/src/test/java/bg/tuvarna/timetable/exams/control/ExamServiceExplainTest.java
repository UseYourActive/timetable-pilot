package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.IgnoredPreference;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The explanations of a schedule built by hand, without solving it. */
class ExamServiceExplainTest {

  private static final String TEACHER_A = "Синтетичен Преподавател А";
  private static final LocalDate AWAY = LocalDate.of(2027, 2, 3);

  private final ExamService service = ExamSolveFixtures.service();

  @Test
  void exams_crowded_into_one_room_break_hard_rules() {
    ExamSchedule schedule = service.problem(ExamSolveFixtures.synthetic(), Fixtures.rooms());
    for (Exam exam : schedule.getExams()) {
      if (!exam.isPinned()) {
        exam.place(exam.getCandidateSlots().get(0), exam.getCandidateRooms().get(0), false);
      }
    }

    assertThat(service.explain(schedule)).isNotEmpty().anyMatch(v -> v.hard());
  }

  @Test
  void an_exam_on_a_day_its_teacher_is_away_is_an_ignored_wish() {
    ExamSchedule schedule = service.problem(ExamSolveFixtures.synthetic(), Fixtures.rooms());
    Exam exam =
        schedule.getExams().stream()
            .filter(e -> !e.isPinned() && e.getExaminers().contains(TEACHER_A))
            .filter(e -> e.getCandidateSlots().stream().anyMatch(s -> s.date().equals(AWAY)))
            .findFirst()
            .orElseThrow();
    ExamSlot away =
        exam.getCandidateSlots().stream().filter(s -> s.date().equals(AWAY)).findFirst().get();
    exam.place(away, exam.getCandidateRooms().get(0), false);

    List<IgnoredPreference> ignored = service.ignoredPreferences(schedule);

    assertThat(ignored).isNotEmpty();
  }

  @Test
  void a_short_solve_returns_a_scored_schedule() {
    ExamSchedule solved =
        service.solve(ExamSolveFixtures.synthetic(), Fixtures.rooms(), Duration.ofSeconds(1));

    assertThat(solved).isNotNull();
    assertThat(solved.getScore()).isNotNull();
  }
}
