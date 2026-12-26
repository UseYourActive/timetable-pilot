package bg.tuvarna.timetable.students.control;

import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.students.entity.Student;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.util.List;
import java.util.Optional;

/** The faculty numbers and their subgroups (ticket #42). */
@ApplicationScoped
public class StudentStore {

  private final StudentRepository students;

  public StudentStore(StudentRepository students) {
    this.students = students;
  }

  /** Replaces the whole list. */
  @Transactional
  public void replace(List<Student> list) {
    students.deleteAll();
    students.flush();
    list.forEach(s -> students.persist(new StudentRow(s.facultyNumber(), s.groupKey())));
  }

  /** The subgroup of a number, empty when the number is not in the list. */
  @Transactional
  public Optional<StudentGroup> group(String facultyNumber) {
    return students
        .findByIdOptional(facultyNumber)
        .map(row -> Student.group(row.groupKey));
  }
}
