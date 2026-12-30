package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.exams.control.ExamMother.exam;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import ai.timefold.solver.core.api.score.buildin.hardsoft.HardSoftScore;
import ai.timefold.solver.core.api.solver.SolutionManager;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamSlot;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.exams.entity.UncheckedExaminer;
import bg.tuvarna.timetable.exams.entity.UncheckedExaminer.Reason;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;
import bg.tuvarna.timetable.planning.control.ConstraintWeights;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/** From a weekly timetable to the classes held on the exam days (E17, E18). */
class WeeklyClassesTest {

  /** A Wednesday: week 1 is the Monday-to-Sunday week that holds it. */
  private static final LocalDate TERM_START = LocalDate.of(2026, 9, 16);

  private static final Teacher RADKOV = new Teacher("r", "РОСЕН СТЕФАНОВ РАДКОВ", "СИТ", List.of());

  /** The Friday of a teaching week. */
  private static LocalDate friday(int week) {
    return LocalDate.of(2026, 9, 18).plusWeeks(week - 1L);
  }

  /** A session whose exam days are these dates, each with two start times. */
  private static ExamSchedule session(List<LocalDate> days, Exam... exams) {
    List<ExamSlot> slots =
        IntStream.range(0, days.size())
            .boxed()
            .flatMap(
                i -> Stream.of(9, 11).map(h -> new ExamSlot(days.get(i), LocalTime.of(h, 0), i)))
            .toList();
    return new ExamSchedule(
        new ExamSession(
            ExamKind.REGULAR, StudyForm.PART_TIME, days.getFirst(), days.getLast(), 4, 1),
        slots,
        List.of(ExamMother.HALL, ExamMother.HALL_2),
        List.of(exams),
        ExamSolveFixtures.defaultWeights().overrides());
  }

  private static List<LocalDate> fridays(int from, int to) {
    return IntStream.rangeClosed(from, to).mapToObj(WeeklyClassesTest::friday).toList();
  }

  private static Timetable timetable(List<Teacher> teachers, Lesson... lessons) {
    return new Timetable(
        TimeGrid.timeslots(),
        List.of(HALL),
        List.of(),
        teachers,
        List.of(lessons),
        ConstraintWeights.defaults().overrides());
  }

  private static List<WeeklyClass> classes(List<LocalDate> days, Lesson... lessons) {
    return WeeklyClasses.of(timetable(List.of(RADKOV), lessons), TERM_START, session(days))
        .classes();
  }

  @Test
  void a_class_of_the_odd_weeks_is_held_on_dates_in_odd_weeks_only() {
    Lesson odd = lesson().weeks(WeekSet.fullTerm().oddWeeks()).at(DayOfWeek.FRIDAY, 3).build();

    assertThat(classes(fridays(1, 6), odd))
        .extracting(WeeklyClass::date)
        .containsExactly(friday(1), friday(3), friday(5));
  }

  @Test
  void a_class_of_weeks_1_to_7_is_not_held_in_week_8() {
    Lesson half = lesson().weeks(WeekSet.range(1, 7)).at(DayOfWeek.FRIDAY, 3).build();

    assertThat(classes(fridays(7, 8), half))
        .extracting(WeeklyClass::date)
        .containsExactly(friday(7));
  }

  @Test
  void no_weekly_class_is_held_before_the_term_start_or_in_week_16() {
    Lesson friday = lesson().at(DayOfWeek.FRIDAY, 3).build();
    Lesson tuesday = lesson().at(DayOfWeek.TUESDAY, 3).build();

    assertThat(classes(List.of(friday(1).minusWeeks(1), friday(15), friday(16)), friday))
        .extracting(WeeklyClass::date)
        .containsExactly(friday(15));
    // The Tuesday of week 1 is before the first teaching day.
    assertThat(classes(List.of(TERM_START.minusDays(1), TERM_START.plusDays(6)), tuesday))
        .extracting(WeeklyClass::date)
        .containsExactly(TERM_START.plusDays(6));
  }

  @Test
  void a_weekly_class_has_its_room_discipline_teacher_and_the_hours_of_the_weekly_grid() {
    Lesson noon =
        lesson()
            .subject("Бази данни")
            .type(LessonType.LAB)
            .teacher(RADKOV)
            .at(DayOfWeek.FRIDAY, 5)
            .build();

    assertThat(classes(fridays(1, 1), noon))
        .singleElement()
        .isEqualTo(
            new WeeklyClass(
                noon.getId(),
                friday(1),
                LocalTime.of(11, 15),
                LocalTime.of(12, 45),
                HALL.id(),
                "Бази данни",
                LessonType.LAB,
                "РОСЕН СТЕФАНОВ РАДКОВ",
                List.of()));
  }

  @Test
  void a_part_time_class_is_held_on_its_own_date_with_the_hours_of_the_part_time_grid() {
    LocalDate before = friday(1).minusWeeks(2);
    Lesson outside = lesson().on(before, 5).build();
    Lesson inside = lesson().weeks(WeekSet.range(1, 1)).on(friday(6), 7).build();

    assertThat(classes(List.of(before, friday(1), friday(6), friday(7)), outside, inside))
        .extracting(WeeklyClass::date, WeeklyClass::start, WeeklyClass::end)
        .containsExactly(
            tuple(before, LocalTime.of(11, 15), LocalTime.of(13, 0)),
            tuple(friday(6), LocalTime.of(13, 15), LocalTime.of(15, 0)));
  }

  @Test
  void a_class_without_a_time_or_a_room_and_a_day_without_exams_give_nothing() {
    Lesson noTime = lesson().at(DayOfWeek.FRIDAY, 3).build();
    noTime.setTimeslot(null);
    Lesson noRoom = lesson().at(DayOfWeek.FRIDAY, 3).build();
    noRoom.setRoom(null);
    Lesson thursday = lesson().at(DayOfWeek.THURSDAY, 3).build();
    Lesson datedElsewhere = lesson().on(friday(4), 5).build();

    assertThat(classes(List.of(friday(3), friday(5)), noTime, noRoom, thursday, datedElsewhere))
        .isEmpty();
  }

  @Test
  void a_session_after_the_term_has_no_classes_and_the_same_score_as_without_them() {
    List<LocalDate> days = List.of(friday(17), friday(18));
    Exam a = exam("a").examiners("доц. Р. Радков").build();
    Exam b = exam("b").examiners("доц. Р. Радков").build();
    ExamSlot slot = new ExamSlot(friday(17), LocalTime.of(9, 0), 0);
    a.keepSlot(slot);
    b.keepSlot(slot);
    a.place(slot, ExamMother.HALL, false);
    b.place(slot, ExamMother.HALL, false);
    ExamSchedule session = session(days, a, b);
    SolutionManager<ExamSchedule, HardSoftScore> scoring =
        SolutionManager.create(ExamSolving.factory(Duration.ofSeconds(1)));
    HardSoftScore today = scoring.update(session);

    WeeklyClasses found =
        WeeklyClasses.of(
            timetable(List.of(RADKOV), lesson().teacher(RADKOV).at(DayOfWeek.FRIDAY, 3).build()),
            TERM_START,
            session);
    session.setWeeklyClasses(found.classes());

    assertThat(found.classes()).isEmpty();
    assertThat(today.hardScore()).isNegative();
    assertThat(scoring.update(session)).isEqualTo(today);
  }

  @Test
  void a_class_names_the_examiners_who_teach_it() {
    Exam one = exam("a").examiners("доц. Р. Радков", "ас. Н. Колев").build();
    Exam two = exam("b").examiners("Росен Радков").build();
    Timetable timetable =
        timetable(List.of(RADKOV), lesson().teacher(RADKOV).at(DayOfWeek.FRIDAY, 3).build());

    assertThat(WeeklyClasses.of(timetable, TERM_START, session(fridays(2, 2), one, two)).classes())
        .singleElement()
        .satisfies(weekly ->
            assertThat(weekly.examiners()).containsExactly("доц. Р. Радков", "Росен Радков"));
  }

  @Test
  void an_examiner_who_fits_nobody_or_several_teachers_is_listed_once_with_the_reason() {
    Teacher svetlana = new Teacher("s1", "СВЕТЛАНА ДИМИТРОВА", "СИТ", List.of());
    Teacher stoyanka = new Teacher("s2", "СТОЯНКА ДИМИТРОВА", "СИТ", List.of());
    Timetable timetable =
        timetable(
            List.of(RADKOV, svetlana, stoyanka),
            lesson().teacher(svetlana).at(DayOfWeek.FRIDAY, 3).build());
    ExamSchedule session =
        session(
            fridays(2, 2),
            exam("a").examiners("С. Димитрова", "Р. Радков").build(),
            exam("b").examiners("ас. Н. Колев", "С. Димитрова").build(),
            exam("c").examiners("ас. Н. Колев").build());

    WeeklyClasses found = WeeklyClasses.of(timetable, TERM_START, session);

    assertThat(found.unchecked())
        .containsExactly(
            new UncheckedExaminer("С. Димитрова", Reason.AMBIGUOUS),
            new UncheckedExaminer("ас. Н. Колев", Reason.NOT_FOUND));
    assertThat(found.classes())
        .singleElement()
        .satisfies(weekly -> assertThat(weekly.examiners()).isEmpty());
  }
}
