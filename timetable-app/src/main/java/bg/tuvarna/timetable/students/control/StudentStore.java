package bg.tuvarna.timetable.students.control;

import bg.tuvarna.timetable.commons.control.SaveLock;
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
  private final SaveLock lock;

  public StudentStore(StudentRepository students, SaveLock lock) {
    this.students = students;
    this.lock = lock;
  }

  /** Replaces the whole list. */
  @Transactional
  public void replace(List<Student> list) {
    lock.take(SaveLock.Saved.STUDENTS);
    students.deleteAll();
    students.flush();
    list.forEach(s -> students.persist(new StudentRow(s.facultyNumber(), s.groupKey())));
  }

  /** The subgroup of a number, empty when the number is not in the list. */
  @Transactional
  public Optional<StudentGroup> group(String facultyNumber) {
    return students.findByIdOptional(facultyNumber).map(row -> Student.group(row.groupKey));
  }
}
