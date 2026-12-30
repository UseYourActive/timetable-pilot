package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.FeasibilityFinding;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.OptionalInt;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * Finds input that no timetable can satisfy, before solving: subgroups whose weekly load does not
 * fit into the grid (R6) and classes that no room in the catalogue can take (R12). These are
 * checks, not constraints: the rules themselves are unchanged. A closed room counts as not there.
 */
public final class Feasibility {

  /**
   * Most hours a subgroup can have in one week with the default R6 limit: every teaching day filled
   * up to it. A programme with its own limit (#21) can have five times that limit.
   */
  public static final int MAX_HOURS_PER_WEEK = TimeGrid.DAYS.size() * DayLoad.MAX_HOURS_PER_DAY;

  private Feasibility() {}

  /** The findings with the default daily limit of 6 hours for every subgroup. */
  public static List<FeasibilityFinding> check(List<LessonSpec> lessons, List<Room> rooms) {
    return check(lessons, rooms, DailyHoursLimits.DEFAULT);
  }

  /** The R6 findings sorted by subgroup, then the R12 findings in the order of the lessons. */
  public static List<FeasibilityFinding> check(
      List<LessonSpec> lessons, List<Room> rooms, DailyHoursLimits limits) {
    List<FeasibilityFinding> findings = new ArrayList<>(weeklyLoad(lessons, limits));
    findings.addAll(rooms(lessons, Room.open(rooms)));
    return findings;
  }

  private static List<FeasibilityFinding> weeklyLoad(
      List<LessonSpec> lessons, DailyHoursLimits limits) {
    Map<StudentGroup, int[]> load = new TreeMap<>();
    for (LessonSpec spec : lessons) {
      for (int week : spec.weeks().weeks()) {
        for (StudentGroup group : spec.groups()) {
          load.computeIfAbsent(group, g -> new int[WeekSet.MAX_WEEK + 1])[week] += spec.hours();
        }
      }
    }
    List<FeasibilityFinding> findings = new ArrayList<>();
    load.forEach((group, weeks) -> {
      int peakWeek = 0;
      for (int week = 1; week < weeks.length; week++) {
        if (weeks[week] > weeks[peakWeek]) {
          peakWeek = week;
        }
      }
      int daily = limits.hoursFor(group);
      int weekly = TimeGrid.DAYS.size() * daily;
      if (weeks[peakWeek] > weekly) {
        findings.add(
            new FeasibilityFinding(
                "R6",
                "R6: %s – %d ч. в седмица %d, а най-много %d (%d дни × %d ч.)"
                    .formatted(
                        group, weeks[peakWeek], peakWeek, weekly, TimeGrid.DAYS.size(), daily)));
      }
    });
    return findings;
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
