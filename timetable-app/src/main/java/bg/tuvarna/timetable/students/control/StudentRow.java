package bg.tuvarna.timetable.students.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** One row of {@code student}: a faculty number and its subgroup key, nothing else. */
@Entity
@Table(name = "student")
class StudentRow {

  @Id
  @Column(name = "faculty_number", length = 20)
  String facultyNumber;

  @Column(name = "group_key", length = 400, nullable = false)
  String groupKey;

  /** For Hibernate. */
  protected StudentRow() {}

  StudentRow(String facultyNumber, String groupKey) {
    this.facultyNumber = facultyNumber;
    this.groupKey = groupKey;
  }
}
