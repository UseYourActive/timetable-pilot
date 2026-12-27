package bg.tuvarna.timetable.settings.entity;

import java.time.LocalDate;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * A holiday or other non-teaching day of the academic calendar (F6), one day or a range of days:
 * nothing dated is planned or exported on it.
 *
 * @param name what the day is, for example {@code Коледа}
 * @param first the first day
 * @param last the last day, inclusive; the same as {@code first} for a single day
 */
public record NonTeachingDay(String name, LocalDate first, LocalDate last) {

  public NonTeachingDay {
    name = name == null ? "" : name.trim();
    if (name.isEmpty()) {
      throw new IllegalArgumentException("Неучебен ден без име: " + first);
    }
    if (last.isBefore(first)) {
      throw new IllegalArgumentException(
          "Периодът „" + name + "“ завършва преди да започне: " + first + " – " + last);
    }
  }

  /** A single day, or a range when {@code last} is given. */
  public static NonTeachingDay of(String name, LocalDate first, @Nullable LocalDate last) {
    return new NonTeachingDay(name, first, last == null ? first : last);
  }

  /** Every date from the first to the last day. */
  public List<LocalDate> dates() {
    return first.datesUntil(last.plusDays(1)).toList();
  }

  /** True when the two share at least one date. */
  public boolean overlaps(NonTeachingDay other) {
    return !other.last.isBefore(first) && !last.isBefore(other.first);
  }
}
