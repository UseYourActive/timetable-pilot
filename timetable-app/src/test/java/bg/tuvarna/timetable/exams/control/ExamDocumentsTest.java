package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.exams.control.ExamMother.G1;
import static bg.tuvarna.timetable.exams.control.ExamMother.G1A;
import static bg.tuvarna.timetable.exams.control.ExamMother.G2;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL;
import static bg.tuvarna.timetable.exams.control.ExamMother.HALL_2;
import static bg.tuvarna.timetable.exams.control.ExamMother.LAB;
import static bg.tuvarna.timetable.exams.control.ExamMother.MONDAY;
import static bg.tuvarna.timetable.exams.control.ExamMother.exam;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.exams.entity.Exam;
import bg.tuvarna.timetable.exams.entity.ExamKind;
import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.ExamSession;
import bg.tuvarna.timetable.exams.entity.ExamSessionInfo;
import bg.tuvarna.timetable.exams.entity.Semester;
import bg.tuvarna.timetable.exams.entity.StudyForm;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.render.control.ExamHtmlRenderer;
import bg.tuvarna.timetable.render.entity.ExamDocument;
import bg.tuvarna.timetable.render.entity.ExamDocument.Owner;
import bg.tuvarna.timetable.render.entity.ExamDocument.Place;
import bg.tuvarna.timetable.render.entity.ExamDocument.Row;
import bg.tuvarna.timetable.render.entity.ExamDocument.Table;
import bg.tuvarna.timetable.render.entity.ExamDocument.UnplacedExam;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Which exam stands in which table of the HTML export, beside which resit and in which order. */
class ExamDocumentsTest {

  private static final StudentGroup PART_TIME = group("КСТ", 3, "BULGARIAN", "з");

  private static StudentGroup group(String specialty, int course, String language, String group) {
    return new StudentGroup(specialty, course, language, group, "");
  }

  private static ExamSessionInfo info(
      ExamKind kind, StudyForm form, @Nullable Integer year, @Nullable Semester semester) {
    return new ExamSessionInfo(
        UUID.randomUUID(),
        "Сесия",
        OffsetDateTime.now(),
        kind,
        form,
        MONDAY,
        MONDAY.plusDays(20),
        1,
        year,
        semester);
  }

  private static ExamDocument document(
      StudyForm form, @Nullable String group, @Nullable String teacher, Exam... exams) {
    ExamSchedule schedule =
        new ExamSchedule(
            new ExamSession(ExamKind.REGULAR, form, MONDAY, MONDAY.plusDays(20), 1, 1),
            List.of(),
            List.of(),
            List.of(exams),
            ExamSolveFixtures.defaultWeights().overrides());
    return ExamDocuments.of(
        schedule, info(ExamKind.REGULAR, form, 2026, Semester.ZIMEN), group, teacher);
  }

  private static ExamDocument fullTime(Exam... exams) {
    return document(StudyForm.FULL_TIME, null, null, exams);
  }

  private static ExamDocument partTime(Exam... exams) {
    return document(StudyForm.PART_TIME, null, null, exams);
  }

  private static List<String> disciplines(Table table) {
    return table.rows().stream().map(Row::discipline).toList();
  }

  private static List<@Nullable Owner> owners(ExamDocument document) {
    return document.tables().stream().map(Table::owner).toList();
  }

  // ---------------------------------------------------------------- full-time

  @Test
  void a_shared_exam_stands_in_the_table_of_each_of_its_groups() {
    ExamDocument document =
        fullTime(
            exam("a").groups(G1, G2).examiners("T1", "T2").at(1, 9).in(LAB).build(),
            exam("b").groups(G1A).build());
    assertThat(owners(document))
        .containsExactly(
            new Owner(2, "1", "СИТ"), new Owner(2, "1а", "СИТ"), new Owner(2, "2", "СИТ"));
    Row shared =
        new Row(
            "Дисциплина a",
            "T1, T2",
            new Place(MONDAY.plusDays(1), ExamMother.slot(1, 9).start(), LAB.id()),
            null);
    assertThat(document.tables().get(0).rows()).containsExactly(shared);
    assertThat(document.tables().get(2).rows()).containsExactly(shared);
    assertThat(document.unplaced()).isEmpty();
  }

  @Test
  void tables_by_course_specialty_language_and_group_with_numbers_as_numbers() {
    ExamDocument document =
        fullTime(
            exam("a")
                .groups(
                    group("СИТ", 2, "BULGARIAN", "1.10"),
                    group("СИТ", 2, "BULGARIAN", "1.2"),
                    group("СИТ", 2, "ENGLISH", "1.1"),
                    group("АИУКС", 3, "BULGARIAN", "1"),
                    group("АИУКС", 2, "BULGARIAN", "7"))
                .build());
    assertThat(owners(document))
        .containsExactly(
            new Owner(2, "7", "АИУКС"),
            new Owner(2, "1.2", "СИТ"),
            new Owner(2, "1.10", "СИТ"),
            new Owner(2, "1.1", "СИТ (ENGLISH)"),
            new Owner(3, "1", "АИУКС"));
  }

  @ParameterizedTest
  @CsvSource({"1.2,1.10,-1", "2,10,-1", "1,1.1,-1", "1а,1б,-1", "1,а,-1", "01,1,-1", "3.1,3.1,0"})
  void group_names_compare_their_numbers_as_numbers(String one, String other, int expected) {
    assertThat(Integer.signum(ExamDocuments.BY_NUMBERS.compare(one, other))).isEqualTo(expected);
    assertThat(Integer.signum(ExamDocuments.BY_NUMBERS.compare(other, one))).isEqualTo(-expected);
  }

  @Test
  void rows_by_date_hour_and_discipline() {
    ExamDocument document =
        fullTime(
            exam("d").at(2, 8).build(),
            exam("c").at(1, 13).build(),
            exam("b").at(1, 9).in(HALL_2).build(),
            exam("a").at(1, 9).build());
    assertThat(disciplines(document.tables().getFirst()))
        .containsExactly("Дисциплина a", "Дисциплина b", "Дисциплина c", "Дисциплина d");
  }

  @Test
  void exams_of_one_sitting_are_rows_of_their_own() {
    ExamDocument document =
        fullTime(
            exam("a").sitting("s").in(HALL).build(), exam("b").sitting("s").in(HALL_2).build());
    assertThat(document.tables().getFirst().rows())
        .extracting(row -> row.place() == null ? "" : row.place().room())
        .containsExactly(HALL.id(), HALL_2.id());
  }

  @Test
  void a_resit_without_groups_takes_those_of_its_regular_exam_and_others_share_one_table() {
    ExamDocument document =
        fullTime(
            exam("a").groups(G2).build(),
            exam("r").groups().resitOf("a").at(9, 9).build(),
            exam("x").groups().resitOf("unknown").at(8, 9).build(),
            exam("y").groups().resit().at(7, 9).build());
    assertThat(document.tables()).hasSize(2);
    assertThat(disciplines(document.tables().getFirst()))
        .containsExactly("Дисциплина a", "Дисциплина r");
    assertThat(document.tables().get(1).owner()).isNull();
    assertThat(disciplines(document.tables().get(1)))
        .containsExactly("Дисциплина y", "Дисциплина x");
  }

  // ---------------------------------------------------------------- part-time

  @Test
  void part_time_groups_of_a_course_share_a_table_with_the_resit_beside_its_regular_exam() {
    ExamDocument document =
        partTime(
            exam("r").groups().resitOf("a").examiners("T1", "T2").at(9, 9).build(),
            exam("a").groups(PART_TIME, group("КСТ", 3, "BULGARIAN", "2")).at(2, 9).build(),
            exam("b").groups(PART_TIME).at(1, 9).build());
    assertThat(owners(document)).containsExactly(new Owner(3, null, "КСТ"));
    Table table = document.tables().getFirst();
    assertThat(table.resitColumns()).isTrue();
    assertThat(disciplines(table)).containsExactly("Дисциплина b", "Дисциплина a");
    assertThat(table.rows().get(0).resit()).isNull();
    Row paired = table.rows().get(1);
    assertThat(paired.examiners()).isEqualTo("T1, T2");
    assertThat(paired.place()).extracting(Place::date).isEqualTo(MONDAY.plusDays(2));
    assertThat(paired.resit()).extracting(Place::date).isEqualTo(MONDAY.plusDays(9));
  }

  @Test
  void a_resit_without_a_partner_in_the_table_has_its_own_row_after_the_regular_dates() {
    ExamDocument document =
        partTime(
            exam("alone").groups(PART_TIME).resit().at(4, 9).build(),
            exam("lost").groups(PART_TIME).resitOf("unplaced").at(3, 9).build(),
            exam("unplaced").groups(PART_TIME).in(null).build(),
            exam("a").groups(PART_TIME).at(8, 9).build(),
            exam("a-1").groups(PART_TIME).resitOf("a").at(10, 9).build(),
            exam("a-2").groups(PART_TIME).resitOf("a").at(10, 9).in(HALL_2).build());
    List<Row> rows = document.tables().getFirst().rows();
    assertThat(rows)
        .extracting(Row::discipline)
        .containsExactly("Дисциплина a", "Дисциплина lost", "Дисциплина alone", "Дисциплина a-2");
    assertThat(rows.getFirst().resit()).extracting(Place::room).isEqualTo(HALL.id());
    assertThat(rows.subList(1, 4))
        .allSatisfy(row -> {
          assertThat(row.place()).isNull();
          assertThat(row.resit()).isNotNull();
        });
  }

  @Test
  void a_part_time_session_of_one_kind_has_five_columns() {
    Table regular = partTime(exam("a").groups(PART_TIME).build()).tables().getFirst();
    assertThat(regular.resitColumns()).isFalse();
    assertThat(regular.rows().getFirst().place()).isNotNull();
    Table resits = partTime(exam("r").groups(PART_TIME).resit().build()).tables().getFirst();
    assertThat(resits.resitColumns()).isFalse();
    assertThat(resits.rows().getFirst().place()).isNotNull();
  }

  // ---------------------------------------------------------------- unplaced

  @Test
  void an_exam_without_slot_or_room_is_listed_once_and_in_no_table() {
    Exam noSlot = exam("a").groups(G1, G2).build();
    noSlot.setSlot(null);
    ExamDocument document =
        fullTime(noSlot, exam("r").groups().resitOf("a").in(null).build(), exam("b").build());
    assertThat(document.tables()).hasSize(1);
    assertThat(disciplines(document.tables().getFirst())).containsExactly("Дисциплина b");
    assertThat(document.unplaced())
        .containsExactly(
            new UnplacedExam("Дисциплина a", "T1", "СИТ 2к. 1, СИТ 2к. 2", false),
            new UnplacedExam("Дисциплина r", "T1", "СИТ 2к. 1, СИТ 2к. 2", true));
  }

  // ---------------------------------------------------------------- filters

  private static ExamDocument filtered(@Nullable String group, @Nullable String teacher) {
    StudentGroup g3 = group("СИТ", 2, "BULGARIAN", "3");
    StudentGroup g4 = group("СИТ", 2, "BULGARIAN", "4");
    return document(
        StudyForm.FULL_TIME,
        group,
        teacher,
        exam("shared").groups(G1, G2, g3, g4).examiners("T1", "T2").build(),
        exam("one").groups(G1).examiners("T3").at(1, 9).build(),
        exam("two").groups(G2).examiners("T1").in(null).build(),
        exam("none").groups().examiners("T1").at(2, 9).build());
  }

  @Test
  void a_group_gives_one_table_also_for_an_exam_of_four_groups() {
    ExamDocument document = filtered("СИТ 2к. 1", null);
    assertThat(owners(document)).containsExactly(new Owner(2, "1", "СИТ"));
    assertThat(disciplines(document.tables().getFirst()))
        .containsExactly("Дисциплина shared", "Дисциплина one");
    assertThat(document.unplaced()).isEmpty();
    assertThat(filtered("СИТ 2к. 2", null).unplaced()).hasSize(1);
  }

  @Test
  void a_teacher_gives_only_their_exams_and_both_filters_narrow_further() {
    ExamDocument teacher = filtered(null, "T1");
    assertThat(teacher.tables()).hasSize(5);
    assertThat(teacher.tables())
        .flatExtracting(ExamDocumentsTest::disciplines)
        .containsOnly("Дисциплина shared", "Дисциплина none");
    assertThat(teacher.unplaced()).hasSize(1);
    ExamDocument both = filtered("СИТ 2к. 1", "T3");
    assertThat(both.tables()).hasSize(1);
    assertThat(disciplines(both.tables().getFirst())).containsExactly("Дисциплина one");
  }

  @Test
  void an_unknown_value_finds_nothing_and_a_blank_one_does_not_filter() {
    for (ExamDocument nothing :
        List.of(filtered("СИТ 2к.", null), filtered(null, "T"), filtered("СИТ 2к. 3", "T3"))) {
      assertThat(nothing.tables()).isEmpty();
      assertThat(nothing.unplaced()).isEmpty();
    }
    assertThat(filtered("", " ")).isEqualTo(filtered(null, null));
  }

  @Test
  void a_part_time_group_gives_the_table_of_its_course_with_its_own_exams() {
    Exam[] exams = {
      exam("a").groups(PART_TIME).build(),
      exam("r").groups().resitOf("a").examiners("T2").at(9, 9).build(),
      exam("b").groups(group("КСТ", 3, "BULGARIAN", "2")).at(1, 9).build(),
      exam("c").groups(group("СИТ", 3, "BULGARIAN", "з")).at(2, 9).build()
    };
    ExamDocument group = document(StudyForm.PART_TIME, "КСТ 3к. з", null, exams);
    assertThat(owners(group)).containsExactly(new Owner(3, null, "КСТ"));
    assertThat(disciplines(group.tables().getFirst())).containsExactly("Дисциплина a");
    assertThat(group.tables().getFirst().rows().getFirst().resit()).isNotNull();
    // The columns stay although only a regular exam, or only a resit, is left.
    Table regular = document(StudyForm.PART_TIME, "КСТ 3к. 2", null, exams).tables().getFirst();
    assertThat(regular.resitColumns()).isTrue();
    Table resit = document(StudyForm.PART_TIME, null, "T2", exams).tables().getFirst();
    assertThat(resit.resitColumns()).isTrue();
    assertThat(resit.rows()).hasSize(1);
    assertThat(resit.rows().getFirst().place()).isNull();
  }

  // ---------------------------------------------------------------- heading

  @Test
  void the_heading_names_the_kind_the_form_the_year_and_the_semester() {
    ExamDocument.Heading regular = fullTime().heading();
    assertThat(regular.title()).isEqualTo("ИЗПИТНА СЕСИЯ");
    assertThat(regular.studyForm()).isEqualTo("редовно обучение");
    assertThat(regular.academicYear()).isEqualTo("уч. 2026/2027 г., зимен семестър");
    ExamDocument.Heading resit = resitHeading(2026, Semester.LETEN);
    assertThat(resit.title()).isEqualTo("ПОПРАВИТЕЛНА СЕСИЯ");
    assertThat(resit.studyForm()).isEqualTo("задочно обучение");
    assertThat(resit.academicYear()).isEqualTo("уч. 2026/2027 г., летен семестър");
    assertThat(resitHeading(2026, null).academicYear()).isEqualTo("уч. 2026/2027 г.");
    assertThat(resitHeading(null, Semester.LETEN).academicYear()).isNull();
  }

  private static ExamDocument.Heading resitHeading(
      @Nullable Integer year, @Nullable Semester semester) {
    ExamSchedule empty =
        new ExamSchedule(
            ExamMother.fullTime(1, 1),
            List.of(),
            List.of(),
            List.of(),
            ExamSolveFixtures.defaultWeights().overrides());
    return ExamDocuments.of(
            empty, info(ExamKind.RESIT, StudyForm.PART_TIME, year, semester), null, null)
        .heading();
  }

  // ---------------------------------------------------------------- the official sessions

  /** The session with every exam on one of its candidate slots and rooms; no solver runs. */
  private static ExamSchedule placed(ExamSessionInput input) {
    ExamSchedule schedule = ExamSolveFixtures.service().problem(input, Fixtures.rooms());
    int i = 0;
    for (Exam exam : schedule.getExams()) {
      var slots = exam.getCandidateSlots();
      var rooms = exam.getCandidateRooms();
      exam.place(slots.get(i % slots.size()), rooms.get(i % rooms.size()), false);
      i++;
    }
    return schedule;
  }

  private static ExamDocument official(ExamSchedule schedule) {
    ExamSession session = schedule.getSession();
    return ExamDocuments.of(
        schedule, info(session.kind(), session.studyForm(), 2026, Semester.ZIMEN), null, null);
  }

  /** The tables of the file and the rows in them, without the header rows. */
  private static void assertTablesAndRows(ExamDocument document, int tables, int rows) {
    String html = ExamHtmlRenderer.render(document);
    assertThat(html.split("<table ", -1)).hasSize(tables + 1);
    long bodyRows =
        Stream.of(html.split("<tbody>", -1))
            .skip(1)
            .mapToLong(
                body -> body.substring(0, body.indexOf("</tbody>")).split("<tr>").length - 1L)
            .sum();
    assertThat(bodyRows).isEqualTo(rows);
    assertThat(html).doesNotContain("Неразпределени", "null");
  }

  @Test
  void the_official_full_time_session_has_182_group_tables_with_537_rows() {
    ExamSchedule schedule = placed(OfficialExams.fullTimeRegular(ExamSolveFixtures.official()));
    ExamDocument document = official(schedule);
    assertTablesAndRows(document, 182, 537);
    assertThat(schedule.getExams()).hasSize(438);
    for (Exam exam : schedule.getExams()) {
      Row row =
          new Row(
              exam.getDiscipline(),
              String.join(", ", exam.getExaminers()),
              new Place(
                  exam.assignedSlot().date(),
                  exam.assignedSlot().start(),
                  exam.assignedRoom().id()),
              null);
      List<Owner> owners =
          exam.getGroups().stream()
              .map(g -> new Owner(g.course(), g.label(), g.specialty()))
              .toList();
      assertThat(document.tables())
          .filteredOn(table -> table.rows().contains(row))
          .extracting(Table::owner)
          .containsExactlyInAnyOrderElementsOf(owners);
      assertThat(document.tables())
          .allSatisfy(
              table -> assertThat(table.rows().stream().filter(row::equals).count()).isLessThan(2));
    }
  }

  @Test
  void the_official_part_time_session_has_111_tables_with_536_pairs() {
    ExamDocument document = official(placed(OfficialExams.partTime(ExamSolveFixtures.official())));
    assertTablesAndRows(document, 111, 536);
    assertThat(document.tables())
        .allSatisfy(table -> assertThat(table.resitColumns()).isTrue())
        .flatExtracting(Table::rows)
        .allSatisfy(row -> {
          assertThat(row.place()).isNotNull();
          assertThat(row.resit()).isNotNull();
        });
  }

  @Test
  void the_official_resit_session_has_one_table_with_198_teachers_and_an_hour() {
    ExamDocument document =
        official(placed(OfficialExams.fullTimeResit(ExamSolveFixtures.official())));
    assertTablesAndRows(document, 1, 198);
    Table table = document.tables().getFirst();
    assertThat(table.owner()).isNull();
    assertThat(table.rows()).extracting(Row::examiners).doesNotHaveDuplicates();
    assertThat(ExamHtmlRenderer.render(document))
        .contains("<th>№</th><th>Преподавател</th><th>Дата</th><th>Зала</th><th>Час</th>");
  }
}
