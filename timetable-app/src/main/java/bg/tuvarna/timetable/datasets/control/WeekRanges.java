package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/**
 * Reads the {@code weeks} field: "1-15", "8-15", "1,3,5", optionally restricted to odd or even
 * weeks ("1-15 нечетни", "четни седмици", "odd").
 */
public final class WeekRanges {

  private static final Pattern RANGE = Pattern.compile("(\\d+)\\s*-\\s*(\\d+)|(\\d+)");

  private WeekRanges() {}

  /** The weeks, or empty when the text names no valid week. */
  public static Optional<WeekSet> parse(@Nullable String text) {
    if (text == null || text.isBlank()) {
      return Optional.empty();
    }
    String lower = text.toLowerCase(Locale.ROOT);
    WeekSet weeks = new WeekSet(0);
    boolean any = false;
    Matcher matcher = RANGE.matcher(lower);
    while (matcher.find()) {
      int from = Integer.parseInt(matcher.group(matcher.group(1) != null ? 1 : 3));
      int to = matcher.group(2) != null ? Integer.parseInt(matcher.group(2)) : from;
      if (from < 1 || to > WeekSet.MAX_WEEK || from > to) {
        return Optional.empty();
      }
      weeks = weeks.union(WeekSet.range(from, to));
      any = true;
    }
    if (!any) {
      weeks = WeekSet.fullTerm();
    }
    if (lower.contains("неч") || lower.contains("odd")) {
      weeks = weeks.oddWeeks();
    } else if (lower.contains("чет") || lower.contains("even")) {
      weeks = weeks.evenWeeks();
    } else if (!any) {
      return Optional.empty();
    }
    return weeks.isEmpty() ? Optional.empty() : Optional.of(weeks);
  }
}
