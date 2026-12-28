package bg.tuvarna.timetable;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * The order of the joiners in every rule (#526, Q001). Timefold builds its index in the order of
 * the joiners, so a comparing joiner in front makes each move walk through almost every class.
 */
class JoinerOrderTest {

  private static final Path COMPONENTS = Path.of("src/main/java/bg/tuvarna/timetable");

  /** The place of each kind of joiner; a joiner never stands before one with a lower number. */
  private static final Map<String, Integer> RANKS =
      Map.of(
          "equal", 0,
          "overlapping", 1,
          "lessThan", 2,
          "lessThanOrEqual", 2,
          "greaterThan", 2,
          "greaterThanOrEqual", 2,
          "filtering", 3);

  private static final Pattern COMMENT = Pattern.compile("//[^\\n]*|/\\*.*?\\*/", Pattern.DOTALL);
  private static final Pattern JOINER = Pattern.compile("\\bJoiners\\s*\\.\\s*(\\w+)\\s*\\(");

  @ParameterizedTest
  @ValueSource(strings = {"planning", "exams"})
  void equal_joiners_stand_before_comparing_ones_in_every_rule(String component)
      throws IOException {
    List<Path> sources;
    try (Stream<Path> files =
        Files.list(COMPONENTS.resolve(component).resolve("control/constraints"))) {
      sources = files.filter(file -> file.toString().endsWith(".java")).sorted().toList();
    }
    List<String> problems = new ArrayList<>();
    int joiners = 0;
    for (Path source : sources) {
      String code = Files.readString(source);
      joiners += joinerLists(code).stream().mapToInt(List::size).sum();
      misplaced(code).forEach(problem -> problems.add(source.getFileName() + ": " + problem));
    }

    assertThat(joiners).as("joiners found in the rules of %s", component).isPositive();
    assertThat(problems).isEmpty();
  }

  @Test
  void a_comparing_joiner_before_an_equal_or_overlapping_one_is_found() {
    assertThat(misplaced("join(b, Joiners.lessThan(A::id), Joiners.equal(A::day))"))
        .containsExactly("lessThan before equal");
    assertThat(misplaced("join(b, Joiners.lessThan(A::id), Joiners.overlapping(A::s, A::e))"))
        .containsExactly("lessThan before overlapping");
    assertThat(misplaced("join(b, Joiners.overlapping(A::s, A::e), Joiners.equal(a -> a.day()))"))
        .containsExactly("overlapping before equal");
  }

  @Test
  void the_right_order_and_separate_joins_are_accepted() {
    assertThat(
            misplaced(
                "join(b, Joiners.equal(a -> a.t().id()), Joiners.overlapping(A::s, A::e),"
                    + " Joiners.lessThan(A::id), Joiners.filtering((a, c) -> a.meets(c)))"))
        .isEmpty();
    assertThat(misplaced("join(b, Joiners.lessThan(A::id)).join(c, Joiners.equal(A::day))"))
        .isEmpty();
    assertThat(misplaced("/* Joiners.lessThan(x), */ join(b, Joiners.equal(A::day))")).isEmpty();
  }

  /** Every pair of neighbours in the wrong order, such as "lessThan before equal". */
  private static List<String> misplaced(String source) {
    List<String> problems = new ArrayList<>();
    for (List<String> joiners : joinerLists(source)) {
      for (int i = 1; i < joiners.size(); i++) {
        String before = joiners.get(i - 1);
        String after = joiners.get(i);
        if (rank(before) > rank(after)) {
          problems.add(before + " before " + after);
        }
      }
    }
    return problems;
  }

  private static int rank(String joiner) {
    Integer rank = RANKS.get(joiner);
    assertThat(rank).as("place of Joiners.%s in the order; add it to RANKS", joiner).isNotNull();
    return rank;
  }

  /** The joiners of each call, in order: joiners with only a comma between them belong together. */
  private static List<List<String>> joinerLists(String source) {
    String code = COMMENT.matcher(source).replaceAll("");
    List<List<String>> lists = new ArrayList<>();
    Matcher matcher = JOINER.matcher(code);
    int end = -1;
    while (matcher.find()) {
      if (end < 0 || !code.substring(end, matcher.start()).strip().equals(",")) {
        lists.add(new ArrayList<>());
      }
      lists.get(lists.size() - 1).add(matcher.group(1));
      end = closing(code, matcher.end());
    }
    return lists;
  }

  /** The position after the parenthesis that closes the one opened just before {@code from}. */
  private static int closing(String code, int from) {
    int depth = 1;
    int at = from;
    while (depth > 0) {
      char c = code.charAt(at++);
      if (c == '(') {
        depth++;
      } else if (c == ')') {
        depth--;
      }
    }
    return at;
  }
}
