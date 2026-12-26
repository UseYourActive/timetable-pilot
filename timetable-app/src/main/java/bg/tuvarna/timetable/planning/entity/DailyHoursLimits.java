package bg.tuvarna.timetable.planning.entity;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Locale;

/**
 * The most academic hours a subgroup may have in one day (R6): a default for everyone and higher
 * limits for the few programmes whose official weekly load does not fit into five days of the
 * default (#21). A problem fact of the timetable, so the rule reads it instead of a constant.
 *
 * @param defaultHours the limit of every subgroup not listed, 6 at TU Varna
 * @param limits the listed programmes with their own limit
 */
public record DailyHoursLimits(int defaultHours, List<Limit> limits) {

  /** The default of R6. */
  public static final int DEFAULT_HOURS = 6;

  /** Only the default of 6 hours. */
  public static final DailyHoursLimits DEFAULT = new DailyHoursLimits(DEFAULT_HOURS, List.of());

  public DailyHoursLimits {
    if (defaultHours < 1) {
      throw new IllegalArgumentException("The daily limit must be positive: " + defaultHours);
    }
    limits = List.copyOf(limits);
  }

  /**
   * One programme with its own limit.
   *
   * @param specialty specialty name, matched like the other specialty settings: equal or a prefix
   *     followed by a space
   * @param course year of study
   * @param hours most academic hours a day
   */
  public record Limit(String specialty, int course, int hours) {
    public Limit {
      if (hours < 1 || course < 1) {
        throw new IllegalArgumentException(
            "Course and hours must be positive: " + specialty + ";" + course + ";" + hours);
      }
    }

    boolean appliesTo(StudentGroup group) {
      if (group.course() != course) {
        return false;
      }
      String name = normalize(group.specialty());
      String configured = normalize(specialty);
      return name.equals(configured) || name.startsWith(configured + " ");
    }
  }

  /** The limit of the subgroup: its programme's own one, otherwise the default. */
  public int hoursFor(StudentGroup group) {
    for (Limit limit : limits) {
      if (limit.appliesTo(group)) {
        return limit.hours();
      }
    }
    return defaultHours;
  }

  /** True when the subgroup's limit is the programme's own one, not the default. */
  public boolean isListed(StudentGroup group) {
    return limits.stream().anyMatch(limit -> limit.appliesTo(group));
  }

  /**
   * Reads configured entries of the form {@code specialty;course;hours}.
   *
   * @param defaultHours the limit of every other subgroup
   * @param entries the configured programmes
   * @param knownSpecialties the specialty names of the reference table; an entry naming another one
   *     is a mistake
   * @throws IllegalArgumentException for a malformed entry or an unknown specialty, naming it
   */
  public static DailyHoursLimits parse(
      int defaultHours, Collection<String> entries, Collection<String> knownSpecialties) {
    List<String> known = knownSpecialties.stream().map(DailyHoursLimits::normalize).toList();
    List<Limit> limits = new ArrayList<>();
    for (String entry : entries) {
      if (entry.isBlank()) {
        continue;
      }
      String[] fields = entry.split(";");
      if (fields.length != 3) {
        throw new IllegalArgumentException(
            "Bad daily-hours limit '" + entry + "': expected specialty;course;hours");
      }
      String specialty = fields[0].trim();
      if (!known.contains(normalize(specialty))) {
        throw new IllegalArgumentException(
            "Unknown specialty '"
                + specialty
                + "' in timetable.daily-hours.limits: it is not a specialty name in specialties.csv");
      }
      try {
        limits.add(
            new Limit(
                specialty, Integer.parseInt(fields[1].trim()), Integer.parseInt(fields[2].trim())));
      } catch (NumberFormatException e) {
        throw new IllegalArgumentException(
            "Bad daily-hours limit '" + entry + "': course and hours must be numbers", e);
      }
    }
    return new DailyHoursLimits(defaultHours, limits);
  }

  private static String normalize(String name) {
    return name.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
  }
}
