package bg.tuvarna.timetable.planning.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.util.Objects;

/**
 * One row of {@code lifted_commitment}: a commitment staff decided is none. Schema owned by Flyway.
 */
@Entity
@Table(name = "lifted_commitment")
@IdClass(LiftedCommitmentRow.Key.class)
class LiftedCommitmentRow {

  @Id
  @Column(name = "teacher_name", length = 200)
  String teacherName;

  @Id
  @Column(name = "day", length = 10)
  String day;

  @Id
  @Column(name = "start_time", length = 5)
  String startTime;

  @Id
  @Column(name = "end_time", length = 5)
  String endTime;

  /** For Hibernate. */
  protected LiftedCommitmentRow() {}

  LiftedCommitmentRow(Key key) {
    this.teacherName = key.teacherName;
    this.day = key.day;
    this.startTime = key.startTime;
    this.endTime = key.endTime;
  }

  /** The composite primary key. */
  static class Key implements Serializable {
    private static final long serialVersionUID = 1L;

    String teacherName = "";
    String day = "";
    String startTime = "";
    String endTime = "";

    /** For Hibernate. */
    protected Key() {}

    Key(String teacherName, String day, String startTime, String endTime) {
      this.teacherName = teacherName;
      this.day = day;
      this.startTime = startTime;
      this.endTime = endTime;
    }

    @Override
    public boolean equals(Object other) {
      return other instanceof Key key
          && teacherName.equals(key.teacherName)
          && day.equals(key.day)
          && startTime.equals(key.startTime)
          && endTime.equals(key.endTime);
    }

    @Override
    public int hashCode() {
      return Objects.hash(teacherName, day, startTime, endTime);
    }
  }
}
