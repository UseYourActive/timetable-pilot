package bg.tuvarna.timetable.planning.entity;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;

/**
 * The teaching weeks (1-based, up to {@link #MAX_WEEK}) in which a class takes place.
 *
 * <p>Two classes only conflict when their week sets overlap, so odd/even-week classes and classes
 * in the first and second half of the term can share a slot (R10).
 *
 * @param mask bit {@code w} is set when the class runs in week {@code w}
 */
public record WeekSet(int mask) {

  /** Highest week number a set can hold. */
  public static final int MAX_WEEK = 30;

  /** Weeks of a regular full-time term. */
  public static final int TERM_WEEKS = 15;

  public WeekSet {
    if (mask < 0 || (mask & 1) != 0) {
      throw new IllegalArgumentException("Invalid week mask " + mask);
    }
  }

  /** Weeks {@code from} to {@code to}, both included. */
  public static WeekSet range(int from, int to) {
    if (from < 1 || to > MAX_WEEK || from > to) {
      throw new IllegalArgumentException("Invalid week range " + from + "-" + to);
    }
    int mask = 0;
    for (int week = from; week <= to; week++) {
      mask |= 1 << week;
    }
    return new WeekSet(mask);
  }

  /** The whole regular term, weeks 1–15. */
  public static WeekSet fullTerm() {
    return range(1, TERM_WEEKS);
  }

  public boolean isEmpty() {
    return mask == 0;
  }

  public boolean contains(int week) {
    return week >= 1 && week <= MAX_WEEK && (mask & (1 << week)) != 0;
  }

  public boolean overlaps(WeekSet other) {
    return (mask & other.mask) != 0;
  }

  public WeekSet union(WeekSet other) {
    return new WeekSet(mask | other.mask);
  }

  public WeekSet intersect(WeekSet other) {
    return new WeekSet(mask & other.mask);
  }

  /** Only the odd weeks of this set. */
  public WeekSet oddWeeks() {
    return new WeekSet(mask & 0xAAAAAAAA);
  }

  /** Only the even weeks of this set. */
  public WeekSet evenWeeks() {
    return new WeekSet(mask & 0x55555554);
  }

  /** The last week of the set, or 0 when it is empty. */
  public int lastWeek() {
    return isEmpty() ? 0 : 31 - Integer.numberOfLeadingZeros(mask);
  }

  /** The weeks of the set, ascending. */
  public List<Integer> weeks() {
    return IntStream.rangeClosed(1, MAX_WEEK).filter(this::contains).boxed().toList();
  }

  /** ODD or EVEN when the set has at least two weeks, all of one parity; EVERY otherwise. */
  public WeekParity parity() {
    if (Integer.bitCount(mask) < 2) {
      return WeekParity.EVERY;
    }
    if (equals(oddWeeks())) {
      return WeekParity.ODD;
    }
    if (equals(evenWeeks())) {
      return WeekParity.EVEN;
    }
    return WeekParity.EVERY;
  }

  /**
   * Label for the timetable sheet: empty for the whole term, "неч. седм." or "четна седм." for
   * biweekly classes, otherwise the week ranges such as "седм. 1-7".
   */
  public String label() {
    if (equals(fullTerm())) {
      return "";
    }
    return switch (parity()) {
      case ODD -> "неч. седм.";
      case EVEN -> "четна седм.";
      case EVERY -> "седм. " + ranges();
    };
  }

  /** Compact ranges such as "1-7, 9". */
  public String ranges() {
    List<String> parts = new ArrayList<>();
    List<Integer> weeks = weeks();
    int i = 0;
    while (i < weeks.size()) {
      int start = weeks.get(i);
      int end = start;
      while (i + 1 < weeks.size() && weeks.get(i + 1) == end + 1) {
        end = weeks.get(++i);
      }
      parts.add(start == end ? Integer.toString(start) : start + "-" + end);
      i++;
    }
    return String.join(", ", parts);
  }

  @Override
  public String toString() {
    return ranges();
  }
}
