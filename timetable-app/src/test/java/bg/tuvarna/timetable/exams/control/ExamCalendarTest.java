package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import ai.timefold.solver.core.api.solver.SolverManager;
import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.Session;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Exams are never planned on a non-teaching day of the academic calendar (F6, #47). */
class ExamCalendarTest {

  private static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);

  private static final ExamSessionInput INPUT =
      new ExamSessionInput(
          false,
          new Session(
              ExamKind.REGULAR,
              StudyForm.FULL_TIME,
              2026,
              "ZIMEN",
              MONDAY,
              MONDAY.plusDays(13),
              null,
              null,
              null),
          List.of(MONDAY.plusDays(1)),
          List.of(
              new ExamInput(
                  "a",
                  "Математика",
                  List.of(),
                  List.of("T1"),
                  30,
                  null,
                  null,
                  null,
                  null,
                  null,
                  null,
                  null,
                  null)));

  private static ExamService service(AcademicCalendar calendar) {
    SolverManager<ExamSchedule, UUID> manager =
        SolverManager.create(ExamSolving.factory(Duration.ofSeconds(1)));
    CalendarStore store =
        new CalendarStore(null, null, null) {
          @Override
          public AcademicCalendar calendar() {
            return calendar;
          }
        };
    return new ExamService(manager, ExamGaps.defaults(), ExamConstraintWeights.defaults(), store);
  }

  @Test
  void the_days_of_the_calendar_and_of_the_session_are_both_closed() {
    AcademicCalendar calendar =
        new AcademicCalendar(
            List.of(
                new NonTeachingDay("Ректорски ден", MONDAY.plusDays(3), MONDAY.plusDays(4)),
                NonTeachingDay.of("Нова година", LocalDate.of(2027, 1, 1), null)));

    ExamSchedule problem = service(calendar).problem(INPUT, Fixtures.rooms());

    assertThat(problem.getSlots())
        .extracting(ExamSlot::date)
        .doesNotContain(MONDAY.plusDays(1), MONDAY.plusDays(3), MONDAY.plusDays(4))
        .contains(MONDAY, MONDAY.plusDays(2), MONDAY.plusDays(5));
    // 14 days, 2 Sundays, 1 closed day of the session, 2 of the calendar: 9 days x 3 start times.
    assertThat(problem.getSlots()).hasSize(27);
  }

  @Test
  void closed_days_are_merged_without_repeats() {
    ExamSessionInput merged = INPUT.closedAlsoOn(List.of(MONDAY.plusDays(1), MONDAY));
    assertThat(merged.nonExamDays()).containsExactly(MONDAY, MONDAY.plusDays(1));
    assertThat(INPUT.closedAlsoOn(List.of())).isSameAs(INPUT);
  }
}
