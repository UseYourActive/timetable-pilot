package bg.tuvarna.timetable.settings.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;
import org.jspecify.annotations.Nullable;

/** One row of {@code non_teaching_day}: a named day or range of days. Schema owned by Flyway. */
@Entity
@Table(name = "non_teaching_day")
class NonTeachingDayRow {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  @Nullable Long id;

  @Column(name = "name", length = 200, nullable = false)
  String name;

  @Column(name = "first_day", nullable = false)
  LocalDate firstDay;

  @Column(name = "last_day", nullable = false)
  LocalDate lastDay;

  /** For Hibernate. */
  protected NonTeachingDayRow() {}

  NonTeachingDayRow(String name, LocalDate firstDay, LocalDate lastDay) {
    this.name = name;
    this.firstDay = firstDay;
    this.lastDay = lastDay;
  }
}
