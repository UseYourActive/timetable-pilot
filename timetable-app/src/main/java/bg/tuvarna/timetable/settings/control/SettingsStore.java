package bg.tuvarna.timetable.settings.control;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.time.LocalDate;
import java.util.Optional;
import org.eclipse.microprofile.config.inject.ConfigProperty;

/** Settings edited in the UI, stored in Postgres, with defaults from configuration. */
@ApplicationScoped
public class SettingsStore {

  static final String TERM_START = "term-start-date";

  private final AppSettingRepository settings;
  private final LocalDate termStartDefault;

  SettingsStore(
      AppSettingRepository settings,
      @ConfigProperty(name = "timetable.term.start-date", defaultValue = "2026-09-14")
          LocalDate termStartDefault) {
    this.settings = settings;
    this.termStartDefault = termStartDefault;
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
    settings
        .findByIdOptional(TERM_START)
        .ifPresentOrElse(
            row -> row.value = date.toString(),
            () -> settings.persist(new AppSettingRow(TERM_START, date.toString())));
  }

  private Optional<String> saved(String key) {
    return settings.findByIdOptional(key).map(row -> row.value);
  }
}
