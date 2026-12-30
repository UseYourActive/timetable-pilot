package bg.tuvarna.timetable.settings.control;

import bg.tuvarna.timetable.commons.control.SaveLock;
import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.settings.entity.PeriodLimit;
import bg.tuvarna.timetable.settings.entity.SettingsChanged;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Event;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jspecify.annotations.Nullable;

/** Settings edited in the UI, stored in Postgres, with defaults from configuration. */
@ApplicationScoped
public class SettingsStore {

  static final String TERM_START = "term-start-date";

  static final String PART_TIME_START = "part-time-start-date";
  static final String PART_TIME_END = "part-time-end-date";

  private final AppSettingRepository settings;
  private final CalendarStore calendar;
  private final SaveLock lock;
  private final LocalDate termStartDefault;
  private final LocalDate partTimeStartDefault;
  private final LocalDate partTimeEndDefault;
  private final @Nullable Event<SettingsChanged> changed;

  @Inject
  SettingsStore(
      AppSettingRepository settings,
      CalendarStore calendar,
      SaveLock lock,
      @Nullable Event<SettingsChanged> changed,
      @ConfigProperty(name = "timetable.term.start-date", defaultValue = "2026-09-14")
          LocalDate termStartDefault,
      @ConfigProperty(name = "timetable.part-time.start-date", defaultValue = "2026-08-31")
          LocalDate partTimeStart,
      @ConfigProperty(name = "timetable.part-time.end-date", defaultValue = "2026-09-19")
          LocalDate partTimeEnd) {
    this.settings = settings;
    this.calendar = calendar;
    this.lock = lock;
    this.termStartDefault = termStartDefault;
    this.partTimeStartDefault = partTimeStart;
    this.partTimeEndDefault = partTimeEnd;
    this.changed = changed;
  }

  /**
   * The dates of part-time study (R9): the saved period, or the configured default, with the
   * non-teaching days of the academic calendar that fall into it as its holidays. Both ends come
   * from one query: between two queries another save can commit, which would give a mixed period.
   */
  @Transactional
  public PartTimePeriod partTimePeriod() {
    Map<String, String> saved =
        settings.find("key in ?1", List.of(PART_TIME_START, PART_TIME_END)).stream()
            .collect(Collectors.toMap(row -> row.key, row -> row.value));
    String start = saved.get(PART_TIME_START);
    String end = saved.get(PART_TIME_END);
    boolean chosen = start != null && end != null;
    LocalDate first = chosen ? LocalDate.parse(start) : partTimeStartDefault;
    LocalDate last = chosen ? LocalDate.parse(end) : partTimeEndDefault;
    return new PartTimePeriod(first, last, calendar.calendar().datesBetween(first, last));
  }

  /**
   * Saves the dates of the settings page in one transaction, so two saves at once leave the dates
   * of one of them and never a mix (#536).
   *
   * @param partTimeStart null, like the end, to leave the part-time period as it is
   */
  @Transactional
  public void save(
      LocalDate termStart, @Nullable LocalDate partTimeStart, @Nullable LocalDate partTimeEnd) {
    Map<String, String> dates = new LinkedHashMap<>();
    if (partTimeStart != null && partTimeEnd != null) {
      dates.putAll(partTimeDates(partTimeStart, partTimeEnd));
    }
    dates.put(TERM_START, termStart.toString());
    store(dates);
  }

  /** Saves the part-time period, replacing any saved one; its free days come from the calendar. */
  @Transactional
  public void savePartTimePeriod(LocalDate start, LocalDate end) {
    store(partTimeDates(start, end));
  }

  private static Map<String, String> partTimeDates(LocalDate start, LocalDate end) {
    if (end.isBefore(start)) {
      throw new IllegalArgumentException(
          "Задочният период завършва преди да започне: " + start + " – " + end);
    }
    PeriodLimit.check("Задочно обучение", start, end);
    return Map.of(PART_TIME_START, start.toString(), PART_TIME_END, end.toString());
  }

  /**
   * Stores the dates and tells the observers once, and only when a date in force has changed:
   * saving the same dates again must not export every timetable again (#543).
   */
  private void store(Map<String, String> dates) {
    lock.take(SaveLock.Saved.SETTINGS);
    boolean same =
        dates.entrySet().stream().allMatch(date -> date.getValue().equals(inForce(date.getKey())));
    dates.forEach(this::save);
    if (!same && changed != null) {
      changed.fire(new SettingsChanged());
    }
  }

  /** The saved date, or the configured default. */
  private String inForce(String key) {
    LocalDate configured =
        switch (key) {
          case TERM_START -> termStartDefault;
          case PART_TIME_START -> partTimeStartDefault;
          case PART_TIME_END -> partTimeEndDefault;
          default -> throw new IllegalArgumentException(key);
        };
    return saved(key).orElse(configured.toString());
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
    store(Map.of(TERM_START, date.toString()));
  }

  private Optional<String> saved(String key) {
    return settings.findByIdOptional(key).map(row -> row.value);
  }
}
