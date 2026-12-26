package bg.tuvarna.timetable.students.entity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.planning.entity.StudentGroup;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The faculty number list (ticket #42) with synthetic numbers. */
class StudentListTest {

  private static final String SIT = "Софтуерни и интернет технологии";
  private static final StudentGroup A = new StudentGroup(SIT, 2, "BULGARIAN", "1", "а");
  private static final StudentGroup B = new StudentGroup(SIT, 2, "BULGARIAN", "1", "б");
  private static final StudentGroup EN = new StudentGroup(SIT, 2, "ENGLISH", "1", "а");
  private static final List<StudentGroup> KNOWN = List.of(A, B, EN);

  @Test
  void each_line_gives_a_number_and_its_subgroup_only() {
    String csv =
        "﻿"
            + StudentList.HEADER
            + "\n99000001;"
            + SIT
            + ";2;BULGARIAN;1а\r\n"
            + "\n"
            + "99000002;"
            + SIT
            + ";2;;1Б\n"
            + "x9000003;"
            + SIT
            + ";2;english;1а\n";

    List<Student> students = StudentList.parse(csv, KNOWN);

    assertThat(students)
        .containsExactly(
            new Student("99000001", A), new Student("99000002", B), new Student("X9000003", EN));
    assertThat(students.getFirst().groupKey()).isEqualTo(A.key());
    assertThat(Student.group(A.key())).isEqualTo(A);
  }

  @Test
  void a_repeated_number_and_an_unknown_group_refuse_the_file_with_their_line_numbers() {
    String csv =
        StudentList.HEADER
            + "\n99000001;"
            + SIT
            + ";2;BULGARIAN;1а\n"
            + "99000002;"
            + SIT
            + ";2;BULGARIAN;7в\n"
            + "99000001;"
            + SIT
            + ";2;BULGARIAN;1б\n";

    assertThatThrownBy(() -> StudentList.parse(csv, KNOWN))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Ред 3: няма подгрупа 7в")
        .hasMessageContaining("Ред 4: номерът 99000001 се повтаря (вече е на ред 2)");
  }

  @Test
  void a_wrong_header_number_course_or_field_count_is_refused() {
    assertThatThrownBy(() -> StudentList.parse("number;group\n1;1а\n", KNOWN))
        .hasMessageContaining("Ред 1");
    String csv =
        StudentList.HEADER
            + "\nИван Иванов;"
            + SIT
            + ";2;BULGARIAN;1а\n"
            + "99000005;"
            + SIT
            + ";втори;BULGARIAN;1а\n"
            + "99000006;1а\n";
    assertThatThrownBy(() -> StudentList.parse(csv, KNOWN))
        .hasMessageContaining("Ред 2: факултетният номер")
        .hasMessageContaining("Ред 3: курсът")
        .hasMessageContaining("Ред 4: очакват се 5 полета");
  }

  @Test
  void numbers_are_trimmed_and_upper_case_and_anything_else_is_not_a_number() {
    assertThat(StudentList.normalize(" ab1234 ")).isEqualTo("AB1234");
    assertThat(StudentList.normalize("12")).isNull();
    assertThat(StudentList.normalize("1234;5")).isNull();
  }
}
