package bg.tuvarna.timetable.settings.control;

import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/** Settings edited in the UI, stored in Postgres, with defaults from configuration. */
@ApplicationScoped
public class SettingsStore {

  static final String TERM_START = "term-start-date";

  static final String PART_TIME_START = "part-time-start-date";
  static final String PART_TIME_END = "part-time-end-date";
  static final String PART_TIME_HOLIDAYS = "part-time-holidays";

  private final AppSettingRepository settings;
  private final LocalDate termStartDefault;
  private final PartTimePeriod partTimeDefault;

  SettingsStore(
      AppSettingRepository settings,
      @ConfigProperty(name = "timetable.term.start-date", defaultValue = "2026-09-14")
          LocalDate termStartDefault,
      @ConfigProperty(name = "timetable.part-time.start-date", defaultValue = "2026-08-31")
          LocalDate partTimeStart,
      @ConfigProperty(name = "timetable.part-time.end-date", defaultValue = "2026-09-19")
          LocalDate partTimeEnd,
      @ConfigProperty(name = "timetable.part-time.holidays", defaultValue = "2026-09-07")
          List<LocalDate> partTimeHolidays) {
    this.settings = settings;
    this.termStartDefault = termStartDefault;
    this.partTimeDefault =
        new PartTimePeriod(partTimeStart, partTimeEnd, Set.copyOf(partTimeHolidays));
  }

  /** The dates of part-time study (R9): the saved period, or the configured default. */
  @Transactional
  public PartTimePeriod partTimePeriod() {
    Optional<String> start = saved(PART_TIME_START);
    Optional<String> end = saved(PART_TIME_END);
    if (start.isEmpty() || end.isEmpty()) {
      return partTimeDefault;
    }
    return new PartTimePeriod(
        LocalDate.parse(start.get()),
        LocalDate.parse(end.get()),
        parseDates(saved(PART_TIME_HOLIDAYS).orElse("")));
  }

  public PartTimePeriod partTimeDefault() {
    return partTimeDefault;
  }

  /** Saves the part-time period, replacing any saved one. */
  @Transactional
  public void savePartTimePeriod(PartTimePeriod period) {
    save(PART_TIME_START, period.start().toString());
    save(PART_TIME_END, period.end().toString());
    save(
        PART_TIME_HOLIDAYS,
        period.holidays().stream()
            .sorted()
            .map(LocalDate::toString)
            .collect(Collectors.joining(",")));
  }

  static Set<LocalDate> parseDates(String text) {
    return Arrays.stream(text.split(","))
        .map(String::trim)
        .filter(value -> !value.isEmpty())
        .map(LocalDate::parse)
        .collect(Collectors.toSet());
  }

  private void save(String key, String value) {
    settings
        .findByIdOptional(key)
        .ifPresentOrElse(
            row -> row.value = value, () -> settings.persist(new AppSettingRow(key, value)));
  }

  /** The first teaching day: the saved one, or the configured default. */
  @Transactional
  public LocalDate termStart() {
    return saved(TERM_START).map(LocalDate::parse).orElse(termStartDefault);
  }

  public LocalDate termStartDefault() {
    return termStartDefault;
  }

  /** Saves the first teaching day, replacing any saved one. */
  @Transactional
  public void saveTermStart(LocalDate date) {
    save(TERM_START, date.toString());
  }

  private Optional<String> saved(String key) {
    return settings.findByIdOptional(key).map(row -> row.value);
  }
}
