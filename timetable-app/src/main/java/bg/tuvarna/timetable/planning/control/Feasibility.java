package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.FeasibilityFinding;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.OptionalInt;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * Finds input that no timetable can satisfy, before solving: subgroups whose whole classes do not
 * fit under their daily limit (R6) and classes that no room in the catalogue can take (R12). These
 * are checks, not constraints: the rules themselves are unchanged.
 */
public final class Feasibility {

  private Feasibility() {}

  /** The findings with the default daily limit of 6 hours for every subgroup. */
  public static List<FeasibilityFinding> check(List<LessonSpec> lessons, List<Room> rooms) {
    return check(lessons, rooms, DailyHoursLimits.DEFAULT);
  }

  /** The R6 findings sorted by subgroup, then the R12 findings in the order of the lessons. */
  public static List<FeasibilityFinding> check(
      List<LessonSpec> lessons, List<Room> rooms, DailyHoursLimits limits) {
    List<FeasibilityFinding> findings = new ArrayList<>(weeklyLoad(lessons, limits));
    findings.addAll(rooms(lessons, rooms));
    return findings;
  }

  /**
   * One finding for each subgroup that breaks its daily limit in every timetable. A class cannot be
   * split over two days, so its length counts: 16 classes of 2 hours are 32 hours and still do not
   * fit into 5 days of 7 hours.
   */
  private static List<FeasibilityFinding> weeklyLoad(
      List<LessonSpec> lessons, DailyHoursLimits limits) {
    Map<StudentGroup, Map<Integer, List<Integer>>> lengths = new TreeMap<>();
    for (LessonSpec spec : lessons) {
      for (StudentGroup group : spec.groups()) {
        Map<Integer, List<Integer>> weeks = lengths.computeIfAbsent(group, g -> new TreeMap<>());
        for (int week : spec.weeks().weeks()) {
          weeks.computeIfAbsent(week, w -> new ArrayList<>()).add(spec.hours());
        }
      }
    }
    // Most weeks of a subgroup, and many subgroups, have the same lengths: spread them once.
    Map<List<Integer>, Set<List<Integer>>> spreads = new HashMap<>();
    List<FeasibilityFinding> findings = new ArrayList<>();
    lengths.forEach((group, weeks) -> {
      int limit = limits.hoursFor(group);
      int worstWeek = 0;
      int worstExcess = 0;
      int lowestLimit = limit;
      for (Map.Entry<Integer, List<Integer>> week : weeks.entrySet()) {
        List<Integer> sorted = week.getValue().stream().sorted(Comparator.reverseOrder()).toList();
        Set<List<Integer>> spread = spreads.computeIfAbsent(sorted, Feasibility::spreads);
        int excess = leastExcess(spread, limit);
        if (excess > worstExcess) {
          worstWeek = week.getKey();
          worstExcess = excess;
        }
        lowestLimit = Math.max(lowestLimit, lowestLimit(spread));
      }
      if (worstExcess > 0) {
        List<Integer> classes = Objects.requireNonNull(weeks.get(worstWeek));
        findings.add(
            new FeasibilityFinding(
                "R6", overload(group, worstWeek, classes, limit, worstExcess, lowestLimit)));
      }
    });
    return findings;
  }

  /**
   * Every way to spread whole classes over the teaching days, as the hours of each day in ascending
   * order: which day has which load makes no difference to R6.
   */
  private static Set<List<Integer>> spreads(List<Integer> lengths) {
    Set<List<Integer>> spreads = Set.of(Collections.nCopies(TimeGrid.DAYS.size(), 0));
    for (int length : lengths) {
      Set<List<Integer>> next = new HashSet<>();
      for (List<Integer> days : spreads) {
        for (int day = 0; day < days.size(); day++) {
          List<Integer> more = new ArrayList<>(days);
          more.set(day, days.get(day) + length);
          Collections.sort(more);
          next.add(more);
        }
      }
      spreads = next;
    }
    return spreads;
  }

  /** The fewest hours above the limit, over all days together, that a spread can have. */
  private static int leastExcess(Set<List<Integer>> spreads, int limit) {
    return spreads.stream()
        .mapToInt(days -> days.stream().mapToInt(hours -> Math.max(0, hours - limit)).sum())
        .min()
        .orElseThrow();
  }

  /** The lowest daily limit that some spread keeps on every day. */
  private static int lowestLimit(Set<List<Integer>> spreads) {
    return spreads.stream().mapToInt(List::getLast).min().orElseThrow();
  }

  private static String overload(
      StudentGroup group, int week, List<Integer> classes, int limit, int excess, int lowestLimit) {
    Map<Integer, Long> counts =
        classes.stream()
            .collect(Collectors.groupingBy(h -> h, TreeMap::new, Collectors.counting()));
    String kinds =
        counts.entrySet().stream()
            .map(e -> "%d × %d ч.".formatted(e.getValue(), e.getKey()))
            .collect(Collectors.joining(" + "));
    return "R6: %s – %d ч. в седмица %d (занятия: %s) не се побират в %d дни × %d ч.: поне %d ч. над границата; най-ниската възможна граница е %d ч. на ден"
        .formatted(
            group,
            classes.stream().mapToInt(Integer::intValue).sum(),
            week,
            kinds,
            TimeGrid.DAYS.size(),
            limit,
            excess,
            lowestLimit);
  }

  private static List<FeasibilityFinding> rooms(List<LessonSpec> lessons, List<Room> rooms) {
    List<FeasibilityFinding> findings = new ArrayList<>();
    for (LessonSpec spec : lessons) {
      if (rooms.stream().noneMatch(spec::accepts)) {
        findings.add(new FeasibilityFinding("R12", noRoom(spec, rooms)));
      }
    }
    return findings;
  }

  private static String noRoom(LessonSpec spec, List<Room> rooms) {
    List<String> needs = new ArrayList<>();
    if (!spec.allowedRoomIds().isEmpty()) {
      needs.add("зали " + String.join(", ", spec.allowedRoomIds().stream().sorted().toList()));
    }
    if (spec.requiredRoomType() != null) {
      needs.add("тип " + spec.requiredRoomType());
    }
    needs.add("≥ " + spec.studentCount() + " места");
    if (spec.needsProjector()) {
      needs.add("проектор");
    }
    if (spec.needsPc()) {
      needs.add("компютър");
    }
    StringBuilder text =
        new StringBuilder(
            "R12: няма зала за %s (%s, %s, %s): %s"
                .formatted(
                    spec.subject(),
                    spec.type().label(),
                    spec.teacher().name(),
                    spec.groups().stream()
                        .map(StudentGroup::toString)
                        .collect(Collectors.joining(", ")),
                    String.join(", ", needs)));
    List<Room> ofKind =
        rooms.stream()
            .filter(r -> spec.requiredRoomType() == null || spec.requiredRoomType() == r.type())
            .filter(r -> spec.allowedRoomIds().isEmpty() || spec.allowedRoomIds().contains(r.id()))
            .toList();
    OptionalInt largest = ofKind.stream().mapToInt(Room::capacity).max();
    if (largest.isEmpty()) {
      text.append(
          spec.allowedRoomIds().isEmpty() ? "; няма зала от този тип" : "; няма такава зала");
    } else if (largest.getAsInt() < spec.studentCount()) {
      text.append("; най-голямата има ").append(largest.getAsInt()).append(" места");
    }
    return text.toString();
  }
}
