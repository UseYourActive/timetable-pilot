package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.Session;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

class ExamProblemBuilderTest {

  private static final LocalDate MONDAY = LocalDate.of(2027, 1, 11);
  private static final ExamGaps GAPS = new ExamGaps(4, 1, 6, 2);

  private static ExamSessionInput input(
      ExamKind kind, StudyForm form, @Nullable Integer gap, List<LocalDate> closed) {
    return new ExamSessionInput(
        false,
        new Session(kind, form, 2026, "ZIMEN", MONDAY, MONDAY.plusDays(13), null, null, gap),
        closed,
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
  }

  private static ExamSchedule build(ExamSessionInput input) {
    return ExamProblemBuilder.build(
        input, Fixtures.rooms(), GAPS, ExamConstraintWeights.defaults());
  }

  @Test
  void slots_skip_sundays_and_non_exam_days() {
    ExamSchedule schedule =
        build(input(ExamKind.REGULAR, StudyForm.FULL_TIME, null, List.of(MONDAY.plusDays(1))));
    assertThat(schedule.getSlots())
        .extracting(ExamSlot::date)
        .noneMatch(date -> date.getDayOfWeek() == DayOfWeek.SUNDAY)
        .doesNotContain(MONDAY.plusDays(1));
    // 14 days, 2 Sundays, 1 closed day: 11 exam days x 3 start times.
    assertThat(schedule.getSlots()).hasSize(33);
    assertThat(schedule.getExams().get(0).getCandidateSlots()).hasSize(33);
  }

  @Test
  void full_time_and_part_time_take_their_own_configured_gap() {
    assertThat(
            build(input(ExamKind.REGULAR, StudyForm.FULL_TIME, null, List.of()))
                .getSession()
                .regularGap())
        .isEqualTo(4);
    assertThat(
            build(input(ExamKind.REGULAR, StudyForm.PART_TIME, null, List.of()))
                .getSession()
                .regularGap())
        .isEqualTo(6);
    assertThat(
            build(input(ExamKind.RESIT, StudyForm.PART_TIME, null, List.of()))
                .getSession()
                .regularGap())
        .isEqualTo(2);
  }

  @Test
  void the_session_can_override_the_gap() {
    var session = build(input(ExamKind.REGULAR, StudyForm.PART_TIME, 3, List.of())).getSession();
    assertThat(session.regularGap()).isEqualTo(3);
    assertThat(session.resitGap()).isEqualTo(2);
  }

  @Test
  void a_session_without_exam_days_is_rejected() {
    ExamSessionInput sunday =
        new ExamSessionInput(
            false,
            new Session(
                ExamKind.REGULAR,
                StudyForm.FULL_TIME,
                2026,
                "ZIMEN",
                MONDAY.minusDays(1),
                MONDAY.minusDays(1),
                null,
                null,
                null),
            List.of(),
            List.of());
    assertThatThrownBy(() -> build(sunday)).isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void synthetic_fixed_exam_is_pinned_to_its_slot_and_room() {
    ExamSchedule schedule = build(ExamSolveFixtures.synthetic());
    assertThat(schedule.getExams())
        .filteredOn(exam -> exam.isPinned())
        .singleElement()
        .satisfies(exam -> assertThat(exam.assignedRoom().id()).isEqualTo("517 Е"));
  }

  @Test
  void synthetic_teacher_wishes_become_problem_facts() {
    ExamSchedule schedule = build(ExamSolveFixtures.synthetic());
    assertThat(schedule.getPreferences())
        .extracting(TeacherPreference::kind)
        .containsExactly(
            PreferenceKind.UNAVAILABLE,
            PreferenceKind.PREFERRED,
            PreferenceKind.UNWANTED,
            PreferenceKind.UNWANTED);
    TeacherPreference mornings = schedule.getPreferences().get(1);
    assertThat(mornings.weekdays()).containsExactlyInAnyOrder(DayOfWeek.MONDAY, DayOfWeek.TUESDAY);
    assertThat(mornings.to()).isEqualTo(LocalTime.of(12, 45));
    assertThat(schedule.getPreferences().get(0).dates()).hasSize(2);
    assertThat(schedule.getPreferences()).extracting(TeacherPreference::id).doesNotHaveDuplicates();
  }

  @Test
  void a_session_without_wishes_has_none() {
    assertThat(
            build(input(ExamKind.REGULAR, StudyForm.FULL_TIME, null, List.of())).getPreferences())
        .isEmpty();
  }

  @Test
  void a_wish_that_ends_before_it_starts_is_rejected() {
    assertThatThrownBy(() ->
            ExamProblemBuilder.preferences(
                List.of(
                    new ExamSessionInput.PreferenceInput(
                        "T1",
                        PreferenceKind.UNWANTED,
                        null,
                        null,
                        LocalTime.of(13, 0),
                        LocalTime.of(9, 0),
                        null))))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
