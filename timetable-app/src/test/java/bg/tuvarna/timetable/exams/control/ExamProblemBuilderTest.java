package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.Session;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamPlacement;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.PreferenceKind;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.exams.entity.TeacherPreference;
import bg.tuvarna.timetable.planning.control.FixedRooms;
import bg.tuvarna.timetable.planning.entity.Room;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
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

  /** 12 days with one exam that names a fixed room and one resit. */
  private static ExamSessionInput named(@Nullable String fixedRoom, @Nullable String resitOf) {
    return new ExamSessionInput(
        false,
        new Session(
            ExamKind.REGULAR,
            StudyForm.FULL_TIME,
            2026,
            "ZIMEN",
            MONDAY,
            MONDAY.plusDays(11),
            null,
            null,
            null),
        List.of(),
        List.of(
            new ExamInput(
                "a",
                "Математика",
                List.of(),
                List.of("Иванов"),
                30,
                null,
                null,
                null,
                null,
                null,
                new ExamSessionInput.FixedSlot(MONDAY, LocalTime.of(9, 0), fixedRoom),
                null,
                null),
            new ExamInput(
                "b",
                "Математика",
                List.of(),
                List.of("Иванов"),
                30,
                null,
                null,
                null,
                null,
                null,
                null,
                ExamKind.RESIT,
                resitOf)),
        List.of(
            new ExamSessionInput.PreferenceInput(
                "Ивановв", PreferenceKind.UNAVAILABLE, null, null, null, null, null)));
  }

  private static void check(ExamSessionInput input) {
    ExamProblemBuilder.requireKnownNames(input, Fixtures.rooms());
  }

  @Test
  void known_names_are_accepted() {
    assertThatCode(() -> check(named("517 Е", "a"))).doesNotThrowAnyException();
    assertThatCode(() -> check(named(null, null))).doesNotThrowAnyException();
  }

  @Test
  void an_unknown_fixed_room_is_refused_with_the_exam_and_the_room() {
    assertThatThrownBy(() -> check(named("999 ЯЯ", "a")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Изпит a: fixed.room „999 ЯЯ“ не е зала за изпити");
  }

  @Test
  void a_shared_room_is_refused_as_a_fixed_room_because_no_exam_can_take_it() {
    Room shared = Fixtures.rooms().stream().filter(Room::isShared).findFirst().orElseThrow();
    assertThatThrownBy(() -> check(named(shared.id(), "a")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining(shared.id());
  }

  @Test
  void a_resit_of_an_unknown_exam_is_refused_with_both_ids() {
    assertThatThrownBy(() -> check(named(null, "no-such-exam")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Изпит b: resitOf „no-such-exam“ не е изпит от сесията");
  }

  @Test
  void a_resit_of_itself_is_refused() {
    assertThatThrownBy(() -> check(named(null, "b")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Изпит b: resitOf „b“ сочи самия изпит");
  }

  @Test
  void every_unknown_name_is_reported_at_once() {
    assertThatThrownBy(() -> check(named("999 ЯЯ", "no-such-exam")))
        .hasMessageContainingAll("999 ЯЯ", "no-such-exam");
  }

  @Test
  void a_stored_session_with_unknown_names_still_builds() {
    ExamSchedule schedule = build(named("999 ЯЯ", "no-such-exam"));
    assertThat(schedule.getExams().get(0).getSlot()).isNotNull();
    assertThat(schedule.getExams().get(0).getRoom()).isNull();
    assertThat(schedule.getPreferences())
        .extracting(TeacherPreference::teacher)
        .containsExactly("Ивановв");
  }

  /** One exam in a session of one day with the given start times. */
  private static ExamSessionInput timed(
      @Nullable Integer hours, ExamSessionInput.@Nullable FixedSlot fixed, LocalTime... starts) {
    return new ExamSessionInput(
        false,
        new Session(
            ExamKind.REGULAR,
            StudyForm.FULL_TIME,
            2026,
            "ZIMEN",
            MONDAY,
            MONDAY,
            null,
            List.of(starts),
            null),
        List.of(),
        List.of(
            new ExamInput(
                "late-exam",
                "Математика",
                List.of(),
                List.of("T1"),
                30,
                null,
                hours,
                null,
                null,
                null,
                fixed,
                null,
                null)));
  }

  private static List<LocalTime> usedStarts(ExamSchedule schedule) {
    return schedule.getExams().getFirst().getCandidateSlots().stream()
        .map(ExamSlot::start)
        .toList();
  }

  @Test
  void a_start_time_from_which_the_exam_runs_past_midnight_is_refused() {
    assertThatThrownBy(() -> build(timed(null, null, LocalTime.of(23, 0))))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Изпит late-exam: 2 ак. ч. не завършват до 20:00 от нито един начален час");
  }

  @Test
  void a_duration_that_runs_past_midnight_is_refused() {
    assertThatThrownBy(() -> build(timed(20, null)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContainingAll("late-exam", "20 ак. ч.");
  }

  @Test
  void only_the_start_times_that_end_by_20_are_used() {
    assertThat(usedStarts(build(timed(2, null, LocalTime.of(9, 0), LocalTime.of(19, 0)))))
        .containsExactly(LocalTime.of(9, 0));
    assertThat(usedStarts(build(timed(2, null, LocalTime.of(9, 0), LocalTime.of(23, 0)))))
        .containsExactly(LocalTime.of(9, 0));
  }

  @Test
  void an_exam_may_end_at_exactly_20_but_not_a_minute_later() {
    // Two academic hours and the break between them are 105 minutes.
    assertThat(usedStarts(build(timed(2, null, LocalTime.of(18, 15)))))
        .containsExactly(LocalTime.of(18, 15));
    assertThatThrownBy(() -> build(timed(2, null, LocalTime.of(18, 16))))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void a_fixed_slot_that_runs_past_midnight_is_refused() {
    var fixed = new ExamSessionInput.FixedSlot(MONDAY, LocalTime.of(23, 0), null);
    assertThatThrownBy(() -> build(timed(2, fixed, LocalTime.of(9, 0), LocalTime.of(23, 0))))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("late-exam");
  }

  /** The example with these agreed places for its first exams; nothing else is agreed. */
  private static ExamSessionInput agreed(ExamSessionInput.FixedSlot... places) {
    ExamSessionInput in = ExamSolveFixtures.synthetic();
    List<ExamInput> exams = new ArrayList<>();
    for (ExamInput exam : in.exams()) {
      exams.add(
          new ExamInput(
              exam.id(),
              exam.discipline(),
              exam.groups(),
              exam.examiners(),
              exam.students(),
              exam.form(),
              exam.durationHours(),
              exam.roomType(),
              exam.rooms(),
              exam.sitting(),
              exams.size() < places.length ? places[exams.size()] : null,
              exam.kind(),
              exam.resitOf()));
    }
    return new ExamSessionInput(
        in.synthetic(), in.session(), in.nonExamDays(), exams, in.teacherPreferences());
  }

  private static ExamSessionInput.FixedSlot at(int day, int hour) {
    return new ExamSessionInput.FixedSlot(LocalDate.of(2027, 1, day), LocalTime.of(hour, 0), null);
  }

  private static final String ADVICE =
      ". Поправете уговорените дати и часове във файла на сесията и го импортирайте отново.";

  @Test
  void an_agreed_date_on_a_closed_day_is_refused_in_bulgarian_with_what_to_do() {
    ExamSessionInput input = agreed(at(26, 8), at(28, 8));

    assertThatThrownBy(() -> build(input.closedAlsoOn(List.of(LocalDate.of(2027, 1, 26)))))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Изпит sit2-math: уговорената дата 26.01.2027 г. не е изпитен ден" + ADVICE);
  }

  @Test
  void every_agreed_date_on_a_closed_day_is_named() {
    ExamSessionInput input = agreed(at(26, 8), at(28, 8));

    assertThatThrownBy(() ->
            build(
                input.closedAlsoOn(List.of(LocalDate.of(2027, 1, 26), LocalDate.of(2027, 1, 28)))))
        .hasMessage(
            "Изпит sit2-math: уговорената дата 26.01.2027 г. не е изпитен ден; "
                + "Изпит sit2-oop-1: уговорената дата 28.01.2027 г. не е изпитен ден"
                + ADVICE);
  }

  @Test
  void an_agreed_hour_that_is_no_start_time_is_refused_by_the_hour() {
    assertThatThrownBy(() -> build(agreed(at(26, 10))))
        .hasMessage(
            "Изпит sit2-math: уговореният час 10:00 на 26.01.2027 г. не е начален час, "
                + "от който изпитът завършва до 20:00"
                + ADVICE);
  }

  @Test
  void a_stored_schedule_with_agreed_dates_that_were_closed_later_can_still_be_read() {
    ExamSessionInput input = agreed(at(26, 8), at(28, 8));

    ExamSchedule read = ExamSolveFixtures.service().problemToRead(input, Fixtures.rooms());

    assertThat(read.getExams().subList(0, 2))
        .extracting(exam -> exam.assignedSlot().date())
        .containsExactly(LocalDate.of(2027, 1, 26), LocalDate.of(2027, 1, 28));
  }

  @Test
  void the_example_and_the_official_sessions_keep_every_slot() {
    var official = ExamSolveFixtures.official();
    for (ExamSessionInput input :
        List.of(
            ExamSolveFixtures.synthetic(),
            OfficialExams.fullTimeRegular(official),
            OfficialExams.fullTimeResit(official),
            OfficialExams.partTime(official))) {
      ExamSchedule schedule = build(input);
      assertThat(schedule.getExams())
          .hasSameSizeAs(input.exams())
          .allSatisfy(exam -> assertThat(exam.getCandidateSlots()).isEqualTo(schedule.getSlots()));
    }
  }

  @Test
  void a_stored_schedule_that_runs_past_midnight_can_still_be_read() {
    LocalTime late = LocalTime.of(23, 0);
    ExamSchedule free =
        ExamSolveFixtures.service().problemToRead(timed(2, null, late), Fixtures.rooms());
    String room = free.getExams().getFirst().getCandidateRooms().getFirst().id();
    var stored = List.of(new ExamPlacement("late-exam", MONDAY, late, room));
    ExamPlacements.apply(free, stored);
    assertThat(ExamPlacements.of(free)).isEqualTo(stored);
    assertThat(ExamSolveFixtures.service().explain(free)).isNotNull();

    var fixed = new ExamSessionInput.FixedSlot(MONDAY, late, "517 Е");
    ExamSchedule agreed =
        ExamSolveFixtures.service().problemToRead(timed(2, fixed, late), Fixtures.rooms());
    assertThat(agreed.getExams().getFirst().assignedSlot().start()).isEqualTo(late);
    assertThat(ExamSolveFixtures.service().explain(agreed)).isNotNull();
  }

  @Test
  void a_late_start_is_not_a_candidate_of_a_stored_exam_that_does_not_use_it() {
    ExamSchedule read =
        ExamSolveFixtures.service()
            .problemToRead(
                timed(2, null, LocalTime.of(9, 0), LocalTime.of(23, 0)), Fixtures.rooms());
    assertThat(usedStarts(read)).containsExactly(LocalTime.of(9, 0));
  }

  @Test
  void a_closed_fixed_room_is_refused_at_the_import_by_name() {
    ExamSessionInput input = ExamSolveFixtures.synthetic();
    assertThatCode(() -> ExamProblemBuilder.requireKnownNames(input, Fixtures.rooms()))
        .doesNotThrowAnyException();
    assertThatThrownBy(() -> ExamProblemBuilder.requireKnownNames(input, closedFixedRoom()))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Изпит sit2-networks: fixed.room „517 Е“ е затворена");
  }

  @Test
  void an_exam_whose_fixed_room_was_closed_keeps_its_time_and_may_take_an_open_room() {
    ExamSchedule schedule =
        ExamSolveFixtures.service().problem(ExamSolveFixtures.synthetic(), closedFixedRoom());

    assertThat(schedule.getExams())
        .filteredOn(exam -> exam.getId().equals("sit2-networks"))
        .singleElement()
        .satisfies(exam -> {
          assertThat(exam.assignedSlot().date()).isEqualTo(LocalDate.of(2027, 1, 27));
          assertThat(exam.assignedSlot().start()).isEqualTo(LocalTime.of(8, 0));
          assertThat(exam.getCandidateSlots()).containsExactly(exam.assignedSlot());
          assertThat(exam.getRoom()).isNull();
          assertThat(exam.isPinned()).isFalse();
          assertThat(exam.getCandidateRooms()).isNotEmpty().noneMatch(Room::closed);
        });
  }

  private static List<Room> closedFixedRoom() {
    return Fixtures.rooms().stream()
        .map(room -> room.id().equals("517 Е") ? FixedRooms.closed(room) : room)
        .toList();
  }
}
