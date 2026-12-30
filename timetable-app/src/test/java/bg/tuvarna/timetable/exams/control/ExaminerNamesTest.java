package bg.tuvarna.timetable.exams.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.Teacher;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Examiners with titles and initials against the names of the weekly timetable (E18). */
class ExaminerNamesTest {

  /** The teachers the examiner may be; the id of each teacher is the name. */
  private static List<String> find(String examiner, String... teachers) {
    return new ExaminerNames(
            Stream.of(teachers).map(name -> new Teacher(name, name, "СИТ", List.of())).toList())
        .find(examiner);
  }

  @ParameterizedTest
  @CsvSource({
    "доц. Р. Радков, РОСЕН СТЕФАНОВ РАДКОВ",
    "Св. Димитрова, СВЕТЛАНА ДИМИТРОВА",
    "гл.ас. д-р Ст. Колев, Ст. Колев",
    "х. ас. М. Бошнаков, МАРТИН ИВАНОВ БОШНАКОВ",
    "доц.Р.Радков, Росен Радков",
    "Росен Радков, РОСЕН СТЕФАНОВ РАДКОВ",
    "Росен Ст. Радков, РОСЕН СТЕФАНОВ РАДКОВ",
    "РОСЕН СТЕФАНОВ РАДКОВ, Р. Радков",
    "Ст. Колев, С. Колев",
    "проф. Славов, Славов"
  })
  void the_same_person_is_found(String examiner, String teacher) {
    assertThat(find(examiner, teacher)).containsExactly(teacher);
  }

  @ParameterizedTest
  @CsvSource({
    "Росен Радков, РУМЕН РАДКОВ",
    "Рос. Радков, РУМЕН РАДКОВ",
    "Р. Радков, РОСЕН РАДКОВА",
    "Рос Радков, РОСЕН РАДКОВ",
    "Иван Петров Иванов, ИВАН СТОЯНОВ ИВАНОВ",
    "проф. Ст. Славов, Славов",
    "Славов, СТЕФАН СЛАВОВ",
    "доц., Славов"
  })
  void another_person_is_not(String examiner, String teacher) {
    assertThat(find(examiner, teacher)).isEmpty();
  }

  @Test
  void the_same_whole_name_goes_before_a_longer_or_shorter_initial() {
    assertThat(find("доц. Св. Димитрова", "С. Димитрова", "Св. Димитрова"))
        .containsExactly("Св. Димитрова");
    assertThat(find("С. Димитрова", "Св. Димитрова", "С. ДИМИТРОВА"))
        .containsExactly("С. ДИМИТРОВА");
  }

  @Test
  void several_teachers_with_a_fitting_name_are_all_returned() {
    assertThat(find("С. Димитрова", "СВЕТЛАНА ДИМИТРОВА", "СТОЯНКА ДИМИТРОВА")).hasSize(2);
    assertThat(find("Св. Димитрова", "СВЕТЛАНА ДИМИТРОВА", "СТОЯНКА ДИМИТРОВА"))
        .containsExactly("СВЕТЛАНА ДИМИТРОВА");
  }

  @Test
  void two_teachers_with_one_name_are_two_and_one_listed_twice_is_one() {
    Teacher first = new Teacher("1", "И. Иванов", "СИТ", List.of());
    Teacher second = new Teacher("2", "И. Иванов", "КНТ", List.of());
    assertThat(new ExaminerNames(List.of(first, second)).find("И. Иванов"))
        .containsExactly("1", "2");
    assertThat(new ExaminerNames(List.of(first, first)).find("И. Иванов")).containsExactly("1");
  }
}
