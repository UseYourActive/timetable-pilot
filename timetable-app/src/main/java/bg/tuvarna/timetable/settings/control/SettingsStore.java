package bg.tuvarna.timetable.settings.control;

import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.settings.entity.SettingsChanged;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Event;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import java.time.LocalDate;
import java.util.Optional;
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
  private final LocalDate termStartDefault;
  private final LocalDate partTimeStartDefault;
  private final LocalDate partTimeEndDefault;
  private final @Nullable Event<SettingsChanged> changed;

  SettingsStore(
      AppSettingRepository settings,
      CalendarStore calendar,
      LocalDate termStartDefault,
      LocalDate partTimeStart,
      LocalDate partTimeEnd) {
    this(settings, calendar, null, termStartDefault, partTimeStart, partTimeEnd);
  }

  @Inject
  SettingsStore(
      AppSettingRepository settings,
      CalendarStore calendar,
      @Nullable Event<SettingsChanged> changed,
      @ConfigProperty(name = "timetable.term.start-date", defaultValue = "2026-09-14")
          LocalDate termStartDefault,
      @ConfigProperty(name = "timetable.part-time.start-date", defaultValue = "2026-08-31")
          LocalDate partTimeStart,
      @ConfigProperty(name = "timetable.part-time.end-date", defaultValue = "2026-09-19")
          LocalDate partTimeEnd) {
    this.settings = settings;
    this.calendar = calendar;
    this.termStartDefault = termStartDefault;
    this.partTimeStartDefault = partTimeStart;
    this.partTimeEndDefault = partTimeEnd;
    this.changed = changed;
  }

  /**
   * The dates of part-time study (R9): the saved period, or the configured default, with the
   * non-teaching days of the academic calendar that fall into it as its holidays.
   */
  @Transactional
  public PartTimePeriod partTimePeriod() {
    Optional<String> start = saved(PART_TIME_START);
    Optional<String> end = saved(PART_TIME_END);
    boolean chosen = start.isPresent() && end.isPresent();
    LocalDate first = chosen ? LocalDate.parse(start.get()) : partTimeStartDefault;
    LocalDate last = chosen ? LocalDate.parse(end.get()) : partTimeEndDefault;
    return new PartTimePeriod(first, last, calendar.calendar().datesBetween(first, last));
  }

  /** Saves the part-time period, replacing any saved one; its free days come from the calendar. */
  @Transactional
  public void savePartTimePeriod(LocalDate start, LocalDate end) {
    if (end.isBefore(start)) {
      throw new IllegalArgumentException(
          "Задочният период завършва преди да започне: " + start + " – " + end);
    }
    save(PART_TIME_START, start.toString());
    save(PART_TIME_END, end.toString());
    changed();
  }

  /** Tells the observers that the dates changed; transactional ones hear it after the commit. */
  private void changed() {
    if (changed != null) {
      changed.fire(new SettingsChanged());
    }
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
    changed();
  }

  private Optional<String> saved(String key) {
    return settings.findByIdOptional(key).map(row -> row.value);
  }
}
