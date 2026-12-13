package bg.tuvarna.timetable.datasets.control;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/** Reads perfokarta group labels: "1а" is group 1, subgroup а; "2" is both subgroups of group 2. */
public final class GroupLabels {

  /** Subgroups assumed when a label names a whole group. */
  public static final List<String> DEFAULT_SUBGROUPS = List.of("а", "б");

  private static final Pattern LABEL = Pattern.compile("^(\\d+)\\s*([^\\d\\s]?)$");
  private static final Map<String, String> LATIN = Map.of("a", "а", "b", "б", "v", "в", "g", "г");

  private GroupLabels() {}

  /**
   * The group number and its subgroups.
   *
   * @param group group number, such as "1"
   * @param subgroups subgroup letters, lower case Cyrillic
   */
  public record GroupLabel(String group, List<String> subgroups) {}

  public static Optional<GroupLabel> parse(@Nullable String text) {
    if (text == null) {
      return Optional.empty();
    }
    Matcher matcher = LABEL.matcher(text.trim().toLowerCase(Locale.ROOT));
    if (!matcher.matches()) {
      return Optional.empty();
    }
    String letter = matcher.group(2);
    if (letter.isEmpty()) {
      return Optional.of(new GroupLabel(matcher.group(1), DEFAULT_SUBGROUPS));
    }
    return Optional.of(
        new GroupLabel(matcher.group(1), List.of(LATIN.getOrDefault(letter, letter))));
  }
}
