package bg.tuvarna.timetable.students.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.students.entity.Student;
import bg.tuvarna.timetable.students.entity.StudentList;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

/** The made-up students of the example on the server (#353): data/synthetic/students.csv. */
class SampleStudentsTest {

  private final ImportResult sample =
      new LessonAssembler(Fixtures.settings(), Fixtures.rooms()).assemble(Fixtures.sampleExport());

  private final Set<StudentGroup> groups =
      sample.lessons().stream().flatMap(l -> l.groups().stream()).collect(Collectors.toSet());

  private static String file() throws IOException {
    return Files.readString(SampleStudents.FILE, StandardCharsets.UTF_8);
  }

  private static List<String> lines() throws IOException {
    return file().lines().skip(1).filter(l -> !l.isBlank()).toList();
  }

  @Test
  void the_file_is_what_the_script_writes_and_the_script_always_writes_the_same() throws IOException {
    assertThat(SampleStudents.csv()).isEqualTo(SampleStudents.csv());
    assertThat(file())
        .as("run SampleStudents (test scope) and commit data/synthetic/students.csv")
        .isEqualTo(SampleStudents.csv());
  }

  @Test
  void every_number_is_made_up_and_starts_with_9921() throws IOException {
    assertThat(lines())
        .isNotEmpty()
        .allSatisfy(l -> assertThat(l.split(";", -1)[0]).matches("9921[0-9]{4}"));
  }

  @Test
  void each_student_belongs_to_a_subgroup_of_the_sample() throws IOException {
    List<Student> students = StudentList.parse(file(), groups);
    assertThat(students).hasSize(lines().size());
    assertThat(students).allSatisfy(s -> assertThat(groups).contains(s.group()));
  }

  @Test
  void the_file_holds_no_names_only_the_five_fields() throws IOException {
    assertThat(file().lines().findFirst()).contains(StudentList.HEADER);
    Set<String> specialties =
        groups.stream().map(StudentGroup::specialty).collect(Collectors.toSet());
    assertThat(lines())
        .allSatisfy(
            l -> {
              String[] cells = l.split(";", -1);
              assertThat(cells).hasSize(5);
              assertThat(specialties).contains(cells[1]);
              assertThat(cells[2]).matches("[0-9]");
              assertThat(cells[3]).isIn("BULGARIAN", "ENGLISH");
              assertThat(cells[4]).matches("[0-9]+[а-я]");
            });
    String text = file();
    for (Teacher t : sample.teachers()) {
      assertThat(text).doesNotContain(t.name());
    }
  }

  @Test
  void several_specialties_courses_and_groups_can_be_tried() {
    List<Student> students = StudentList.parse(SampleStudents.csv(), groups);
    assertThat(students.stream().map(s -> s.group().specialty()).distinct().count())
        .isGreaterThan(1);
    assertThat(students.stream().map(s -> s.group().course()).distinct().count())
        .isGreaterThan(1);
    assertThat(students.stream().map(s -> s.group().cohortKey()).distinct().count())
        .isGreaterThan(2);
    assertThat(students.stream().map(Student::group).distinct().count()).isEqualTo(groups.size());
  }
}
