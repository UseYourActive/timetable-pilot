package bg.tuvarna.timetable.settings.entity;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/**
 * The longest period staff may save (#540): the part-time period, one entry of the academic
 * calendar and an exam session. Their dates are listed one by one, so a mistyped year would use up
 * the memory of the server. Only saving is checked; what is already stored can still be read.
 */
public final class PeriodLimit {

  /** No period of the university is longer than a year, a leap year included. */
  public static final int MAX_DAYS = 366;

  private PeriodLimit() {}

  /**
   * Refuses a period of more than {@link #MAX_DAYS} days, both ends counted.
   *
   * @param name what the period is, for the message
   * @throws IllegalArgumentException naming the period, its length and the limit
   */
  public static void check(String name, LocalDate first, LocalDate last) {
    long days = ChronoUnit.DAYS.between(first, last) + 1;
    if (days > MAX_DAYS) {
      throw new IllegalArgumentException(
          "Твърде дълъг период „%s“: %s – %s са %d дни, а са позволени най-много %d дни."
              .formatted(name, first, last, days, MAX_DAYS));
    }
  }
}
