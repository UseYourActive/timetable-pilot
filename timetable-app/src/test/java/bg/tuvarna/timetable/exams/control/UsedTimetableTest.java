package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.exams.control.ExamMother.exam;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.exams.entity.UncheckedExaminer;
import bg.tuvarna.timetable.exams.entity.UncheckedExaminer.Reason;
import bg.tuvarna.timetable.exams.entity.WeeklyCheck;
import bg.tuvarna.timetable.exams.entity.WeeklyCheck.State;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** What an exam run stores of the weekly timetable, and what it says about it. */
class UsedTimetableTest {

  private static final LocalDate MONDAY = LocalDate.of(2026, 10, 5);
  private static final WeeklyCheck.Source SOURCE =
      new WeeklyCheck.Source(
          UUID.randomUUID(), "Зимен", OffsetDateTime.parse("2026-09-01T09:00:00Z"));
  private static final Teacher RADKOV = new Teacher("r", "РОСЕН СТЕФАНОВ РАДКОВ", "СИТ", List.of());
  private static final Teacher IVAN = new Teacher("i", "ИВАН ИВАНОВ", "СИТ", List.of());
  private static final Teacher ILIA = new Teacher("j", "ИЛИЯ ИВАНОВ", "СИТ", List.of());

  /** A session on two Mondays and the Tuesday after the first one. */
  private static ExamSchedule session(LocalDate monday, Exam... exams) {
    List<LocalDate> days = List.of(monday, monday.plusDays(1), monday.plusWeeks(1));
    return new ExamSchedule(
        new ExamSession(
            ExamKind.REGULAR, StudyForm.PART_TIME, days.getFirst(), days.getLast(), 4, 1),
        days.stream().map(day -> new ExamSlot(day, LocalTime.of(9, 0), days.indexOf(day))).toList(),
        List.of(ExamMother.HALL),
        List.of(exams),
        ExamSolveFixtures.defaultWeights().overrides());
  }

  private static PublishedTimetables.Published published(Lesson... lessons) {
    Timetable timetable =
        new Timetable(
            TimeGrid.timeslots(),
            List.of(),
            List.of(),
            List.of(RADKOV, IVAN, ILIA),
            List.of(lessons),
            ConstraintWeights.defaults().overrides());
    return new PublishedTimetables.Published(SOURCE, timetable, LocalDate.of(2026, 9, 14));
  }

  private static final Lesson ON_MONDAY =
      lesson().id("mon").teacher(RADKOV).at(DayOfWeek.MONDAY, 3).build();
  private static final Lesson ON_TUESDAY =
      lesson().id("tue").teacher(RADKOV).at(DayOfWeek.TUESDAY, 3).build();

  @Test
  void a_class_on_several_dates_is_written_once_and_read_back_as_the_same_facts() throws Exception {
    ExamSchedule session = session(MONDAY, exam("a").examiners("доц. Р. Радков").build());
    PublishedTimetables.Published published = published(ON_MONDAY, ON_TUESDAY);

    String json = Fixtures.mapper().writeValueAsString(UsedTimetable.of(published, session));
    UsedTimetable read = Fixtures.mapper().readValue(json, UsedTimetable.class);

    assertThat(json).containsOnlyOnce("\"mon\"").containsOnlyOnce("\"tue\"");
    assertThat(read.classes())
        .extracting(UsedTimetable.HeldClass::dates)
        .containsExactly(List.of(MONDAY, MONDAY.plusWeeks(1)), List.of(MONDAY.plusDays(1)));
    assertThat(read.weeklyClasses())
        .isEqualTo(
            WeeklyClasses.of(published.timetable(), published.termStart(), session).classes())
        .hasSize(3)
        .extracting(WeeklyClass::examiners)
        .containsOnly(List.of("доц. Р. Радков"));
    assertThat(read.check().state()).isEqualTo(State.CHECKED);
    assertThat(read.check().classes()).isEqualTo(2);
    assertThat(read.check().timetable().id()).isEqualTo(SOURCE.id());
    assertThat(read.check().timetable().name()).isEqualTo("Зимен");
    assertThat(read.check().timetable().publishedAt().toInstant())
        .isEqualTo(SOURCE.publishedAt().toInstant());
  }

  @Test
  void unchecked_examiners_are_sorted_by_name_with_their_reason() {
    ExamSchedule session =
        session(MONDAY, exam("a").examiners("Я. Няма", "И. Иванов", "А. Няма").build());

    assertThat(UsedTimetable.of(published(ON_MONDAY), session).check().uncheckedExaminers())
        .containsExactly(
            new UncheckedExaminer("А. Няма", Reason.NOT_FOUND),
            new UncheckedExaminer("И. Иванов", Reason.AMBIGUOUS),
            new UncheckedExaminer("Я. Няма", Reason.NOT_FOUND));
  }

  @Test
  void a_session_after_the_term_has_no_classes_names_the_timetable_and_no_examiners() {
    ExamSchedule session =
        session(LocalDate.of(2027, 2, 1), exam("a").examiners("А. Няма").build());

    assertThat(UsedTimetable.of(published(ON_MONDAY), session).check())
        .isEqualTo(new WeeklyCheck(State.NO_CLASSES, SOURCE, 0, List.of()));
  }

  @Test
  void no_timetable_is_a_record_of_its_own_and_survives_the_json() throws Exception {
    String json = Fixtures.mapper().writeValueAsString(UsedTimetable.none());

    UsedTimetable read = Fixtures.mapper().readValue(json, UsedTimetable.class);

    assertThat(read.weeklyClasses()).isEmpty();
    assertThat(read.check()).isEqualTo(new WeeklyCheck(State.NO_TIMETABLE, null, 0, List.of()));
    assertThat(WeeklyCheck.notRecorded())
        .isEqualTo(new WeeklyCheck(State.NOT_RECORDED, null, 0, List.of()));
  }
}
