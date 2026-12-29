package bg.tuvarna.timetable.exams.control;

import static bg.tuvarna.timetable.planning.control.LessonMother.T1;
import static bg.tuvarna.timetable.planning.control.LessonMother.T2;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.ExamInput;
import bg.tuvarna.timetable.exams.control.ExamSessionInput.GroupInput;
import bg.tuvarna.timetable.exams.entity.Semester;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

/** Which exams a dataset proposes (ticket #883). */
class ExamProposalsTest {

  private static final StudentGroup A1 = group("СИТ", 2, "BULGARIAN", "1", "а");
  private static final StudentGroup B1 = group("СИТ", 2, "BULGARIAN", "1", "б");
  private static final StudentGroup A2 = group("СИТ", 2, "BULGARIAN", "2", "а");

  private static StudentGroup group(
      String specialty, int course, String language, String group, String subgroup) {
    return new StudentGroup(specialty, course, language, group, subgroup);
  }

  private static GroupInput whole(StudentGroup group) {
    return new GroupInput(
        group.specialty(), group.course(), group.language(), group.group(), null);
  }

  private static ExamProposal winter(LessonSpec... lessons) {
    return ExamProposals.from(List.of(lessons), Semester.ZIMEN);
  }

  private static List<GroupInput> groups(ExamProposal proposal) {
    return proposal.exams().stream().flatMap(exam -> exam.groups().stream()).toList();
  }

  @Test
  void both_subgroups_become_one_exam_of_the_whole_group_with_the_defaults_left_out() {
    ExamProposal proposal = winter(lesson().subject("Бази данни").groups(A1, B1).spec());

    assertThat(proposal.semester()).isEqualTo(Semester.ZIMEN);
    assertThat(proposal.academicYear()).isEqualTo(2026);
    assertThat(proposal.exams())
        .containsExactly(
            new ExamInput(
                "exam-1",
                "Бази данни",
                List.of(whole(A1)),
                List.of(T1.name()),
                30,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null));
  }

  @Test
  void subgroups_with_a_lecture_each_and_a_single_subgroup_give_the_whole_group_too() {
    assertThat(groups(winter(lesson().groups(A1).spec(), lesson().groups(B1).spec())))
        .containsExactly(whole(A1));
    assertThat(groups(winter(lesson().groups(B1).spec()))).containsExactly(whole(A1));
  }

  @Test
  void a_shared_lecture_gives_one_exam_for_each_group_specialty_and_course() {
    StudentGroup other = group("КСТ", 2, "BULGARIAN", "1", "а");
    StudentGroup higher = group("СИТ", 3, "BULGARIAN", "1", "а");

    ExamProposal proposal = winter(lesson().groups(A1, B1, A2, other, higher).spec());

    assertThat(groups(proposal))
        .containsExactly(whole(other), whole(A1), whole(A2), whole(higher));
    assertThat(proposal.exams()).allSatisfy(exam -> assertThat(exam.groups()).hasSize(1));
  }

  @Test
  void groups_with_the_same_number_in_two_languages_have_two_exams() {
    StudentGroup english = group("СИТ", 2, "ENGLISH", "1", "а");

    assertThat(groups(winter(lesson().groups(english, A1).spec())))
        .containsExactly(whole(A1), whole(english));
  }

  @Test
  void several_lectures_of_a_discipline_are_one_exam_with_each_teacher_once_by_name() {
    Teacher first = new Teacher("t9", "Ана Иванова", "СИТ", List.of());

    ExamProposal proposal =
        winter(
            lesson().teacher(T1).groups(A1).spec(),
            lesson().teacher(T2).groups(A1, B1).spec(),
            lesson().teacher(T1).groups(B1).spec(),
            lesson().teacher(first).groups(A1).spec());

    assertThat(proposal.exams())
        .singleElement()
        .extracting(ExamInput::examiners)
        .isEqualTo(List.of(first.name(), T2.name(), T1.name()));
  }

  @ParameterizedTest
  @EnumSource(value = LessonType.class, mode = EnumSource.Mode.EXCLUDE, names = "LECTURE")
  void other_classes_lead_to_no_exam(LessonType type) {
    assertThat(winter(lesson().type(type).groups(A1).spec()).exams()).isEmpty();
  }

  @Test
  void only_the_asked_semester_counts() {
    LessonSpec winter = lesson().subject("Зимна").groups(A1).spec();
    LessonSpec summer =
        lesson().subject("Лятна").semester("ЛЕТЕН").academicYear("2025/2026").groups(A1).spec();
    List<LessonSpec> both = List.of(winter, summer);

    ExamProposal first = ExamProposals.from(both, Semester.ZIMEN);
    ExamProposal second = ExamProposals.from(both, Semester.LETEN);

    assertThat(first.exams()).extracting(ExamInput::discipline).containsExactly("Зимна");
    assertThat(first.academicYear()).isEqualTo(2026);
    assertThat(second.exams()).extracting(ExamInput::discipline).containsExactly("Лятна");
    assertThat(second.academicYear()).isEqualTo(2025);
  }

  @Test
  void only_the_newest_academic_year_with_a_lecture_counts() {
    ExamProposal proposal =
        winter(
            lesson().subject("Стара").academicYear("2025/2026").groups(A1).spec(),
            lesson().subject("Нова").academicYear("2026/2027").groups(A1).spec(),
            lesson().subject("Без година").academicYear("").groups(A1).spec(),
            lesson().type(LessonType.LAB).academicYear("2027/2028").groups(A1).spec());

    assertThat(proposal.exams()).extracting(ExamInput::discipline).containsExactly("Нова");
    assertThat(proposal.academicYear()).isEqualTo(2026);
  }

  @Test
  void lectures_without_a_year_are_proposed_without_one() {
    ExamProposal proposal = winter(lesson().academicYear("").groups(A1).spec());

    assertThat(proposal.exams()).hasSize(1);
    assertThat(proposal.academicYear()).isNull();
  }

  @Test
  void no_lecture_gives_no_exam_and_no_year() {
    assertThat(winter()).isEqualTo(new ExamProposal(Semester.ZIMEN, null, List.of()));
  }

  @Test
  void the_order_and_the_ids_do_not_depend_on_the_order_of_the_classes() {
    StudentGroup tenth = group("СИТ", 2, "BULGARIAN", "10", "а");
    List<LessonSpec> lessons =
        new ArrayList<>(
            List.of(
                lesson().subject("Б").groups(tenth, A2, A1).spec(),
                lesson().subject("А").groups(A2).spec()));

    List<ExamInput> exams = ExamProposals.from(lessons, Semester.ZIMEN).exams();
    Collections.reverse(lessons);

    assertThat(exams)
        .extracting(exam -> exam.id() + " " + exam.groups().getFirst().group() + exam.discipline())
        .containsExactly("exam-1 1Б", "exam-2 2А", "exam-3 2Б", "exam-4 10Б");
    assertThat(ExamProposals.from(lessons, Semester.ZIMEN).exams()).isEqualTo(exams);
  }

  @Test
  void the_sample_proposes_104_exams_of_45_disciplines() {
    ImportResult sample =
        new LessonAssembler(Fixtures.settings(), Fixtures.rooms())
            .assemble(Fixtures.sampleExport());

    ExamProposal proposal = ExamProposals.from(sample.lessons(), Semester.ZIMEN);

    assertThat(proposal.academicYear()).isEqualTo(2026);
    assertThat(proposal.exams()).hasSize(104);
    assertThat(proposal.exams()).extracting(ExamInput::id).doesNotHaveDuplicates();
    assertThat(
            proposal.exams().stream()
                .map(
                    exam -> {
                      GroupInput group = exam.groups().getFirst();
                      return List.of(group.specialty(), group.course(), exam.discipline());
                    })
                .distinct())
        .hasSize(45);
    List<ExamInput> analysis =
        proposal.exams().stream()
            .filter(exam -> exam.discipline().equals("Системен анализ"))
            .filter(
                exam ->
                    exam.groups()
                        .getFirst()
                        .specialty()
                        .equals("Софтуерни и интернет технологии"))
            .filter(exam -> exam.groups().getFirst().course() == 2)
            .toList();
    assertThat(analysis)
        .extracting(exam -> exam.groups().getFirst().group())
        .containsExactly("1", "2", "3", "4");
    assertThat(analysis)
        .allSatisfy(
            exam -> assertThat(exam.examiners()).containsExactly("Мая Петрова Тодорова"));
  }

  @ParameterizedTest
  @NullSource
  @ValueSource(strings = {"", " "})
  void a_missing_semester_is_refused(String name) {
    assertThatThrownBy(() -> Semester.parse(name))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Липсва semester: изберете ZIMEN или LETEN.");
  }

  @Test
  void a_semester_is_read_by_its_exact_name() {
    assertThat(Semester.parse("ZIMEN")).isEqualTo(Semester.ZIMEN);
    assertThat(Semester.parse("LETEN")).isEqualTo(Semester.LETEN);
    assertThatThrownBy(() -> Semester.parse("zimen"))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Непознат semester „zimen“: изберете ZIMEN или LETEN.");
  }
}
