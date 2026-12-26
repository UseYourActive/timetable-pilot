package bg.tuvarna.timetable.planning.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.util.Objects;

/**
 * One row of {@code teacher_availability}: one entered hour of a teacher. Schema owned by Flyway.
 */
@Entity
@Table(name = "teacher_availability")
@IdClass(TeacherAvailabilityRow.Key.class)
class TeacherAvailabilityRow {

  @Id
  @Column(name = "teacher_name", length = 200)
  String teacherName;

  @Id
  @Column(name = "day", length = 10)
  String day;

  @Id
  @Column(name = "hour")
  int hour;

  @Column(name = "kind", length = 12, nullable = false)
  String kind;

  /** For Hibernate. */
  protected TeacherAvailabilityRow() {}

  TeacherAvailabilityRow(String teacherName, String day, int hour, String kind) {
    this.teacherName = teacherName;
    this.day = day;
    this.hour = hour;
    this.kind = kind;
  }

  /** The composite primary key. */
  static class Key implements Serializable {
    private static final long serialVersionUID = 1L;

    String teacherName = "";
    String day = "";
    int hour;

    @Override
    public boolean equals(Object other) {
      return other instanceof Key key
          && hour == key.hour
          && teacherName.equals(key.teacherName)
          && day.equals(key.day);
    }

    @Override
    public int hashCode() {
      return Objects.hash(teacherName, day, hour);
    }
  }
}
