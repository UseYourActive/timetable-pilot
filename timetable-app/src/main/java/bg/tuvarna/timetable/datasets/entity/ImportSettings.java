package bg.tuvarna.timetable.datasets.entity;

import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * How perfokarta rows become weekly classes.
 *
 * @param subgroupSize expected students per subgroup (a group is two subgroups)
 * @param maritimeSpecialties configured maritime specialty names (R4), matched as name prefixes
 * @param maritimeLastWeek last teaching week of maritime specialties (R3)
 * @param finalYearCourse the last bachelor year, which has a shorter term
 * @param finalYearLastWeek last teaching week of the final year
 * @param specialties sheet codes and streams per specialty
 * @param biweekly disciplines that run every other week
 * @param longClassSpecialties specialties whose courses 3 and 4 take 3-hour classes (R3), matched
 *     like the maritime names
 */
public record ImportSettings(
    int subgroupSize,
    List<String> maritimeSpecialties,
    int maritimeLastWeek,
    int finalYearCourse,
    int finalYearLastWeek,
    List<SpecialtyInfo> specialties,
    List<BiweeklyRule> biweekly,
    List<String> longClassSpecialties) {

  private static final Pattern SPACES = Pattern.compile("\\s+");

  public ImportSettings {
    longClassSpecialties = List.copyOf(longClassSpecialties);
    maritimeSpecialties = List.copyOf(maritimeSpecialties);
    specialties = List.copyOf(specialties);
    biweekly = List.copyOf(biweekly);
  }

  /** Settings without 3-hour classes. */
  public ImportSettings(
      int subgroupSize,
      List<String> maritimeSpecialties,
      int maritimeLastWeek,
      int finalYearCourse,
      int finalYearLastWeek,
      List<SpecialtyInfo> specialties,
      List<BiweeklyRule> biweekly) {
    this(
        subgroupSize,
        maritimeSpecialties,
        maritimeLastWeek,
        finalYearCourse,
        finalYearLastWeek,
        specialties,
        biweekly,
        List.of());
  }

  /** Settings without a final-year rule, specialty table or every-other-week rules. */
  public ImportSettings(int subgroupSize, List<String> maritimeSpecialties, int maritimeLastWeek) {
    this(
        subgroupSize,
        maritimeSpecialties,
        maritimeLastWeek,
        0,
        WeekSet.TERM_WEEKS,
        List.of(),
        List.of(),
        List.of());
  }

  /**
   * True when the specialty is maritime: its name equals a configured name or starts with it
   * followed by a space ("Корабостроене и морска техника" matches "Корабостроене").
   */
  public boolean isMaritime(String specialty) {
    return matches(maritimeSpecialties, specialty);
  }

  /** True when the specialty's courses 3 and 4 take 3-hour classes (R3). */
  public boolean isLongClass(String specialty) {
    return matches(longClassSpecialties, specialty);
  }

  private static boolean matches(List<String> names, String specialty) {
    String name = normalize(specialty);
    return names.stream()
        .map(ImportSettings::normalize)
        .filter(configured -> !configured.isEmpty())
        .anyMatch(configured -> name.equals(configured) || name.startsWith(configured + " "));
  }

  /** The last teaching week of a class: maritime (R3), final year, or the regular term. */
  public int lastWeek(int course, boolean maritime) {
    if (maritime) {
      return maritimeLastWeek;
    }
    return course == finalYearCourse ? finalYearLastWeek : WeekSet.TERM_WEEKS;
  }

  /** True when the discipline's classes of this kind run every other week. */
  public boolean isBiweekly(String specialty, int course, String discipline, LessonType type) {
    return biweekly.contains(new BiweeklyRule(specialty, course, discipline, type));
  }

  public Optional<SpecialtyInfo> specialty(String name) {
    return specialties.stream().filter(s -> s.name().equals(name)).findFirst();
  }

  private static String normalize(String name) {
    return SPACES.matcher(name.trim()).replaceAll(" ").toLowerCase(Locale.ROOT);
  }
}
