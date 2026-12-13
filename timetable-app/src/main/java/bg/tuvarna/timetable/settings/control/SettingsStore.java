package bg.tuvarna.timetable.settings.control;

import static bg.tuvarna.timetable.db.Tables.APP_SETTING;

import jakarta.enterprise.context.ApplicationScoped;
import java.time.LocalDate;
import java.util.Optional;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jooq.DSLContext;

/** Settings edited in the UI, stored in Postgres, with defaults from configuration. */
@ApplicationScoped
public class SettingsStore {

  static final String TERM_START = "term-start-date";

  private final DSLContext dsl;
  private final LocalDate termStartDefault;

  public SettingsStore(
      DSLContext dsl,
      @ConfigProperty(name = "timetable.term.start-date", defaultValue = "2026-09-14")
          LocalDate termStartDefault) {
    this.dsl = dsl;
    this.termStartDefault = termStartDefault;
  }

  /** The first teaching day: the saved one, or the configured default. */
  public LocalDate termStart() {
    return saved(TERM_START).map(LocalDate::parse).orElse(termStartDefault);
  }

  public LocalDate termStartDefault() {
    return termStartDefault;
  }

  public void saveTermStart(LocalDate date) {
    dsl.insertInto(APP_SETTING)
        .set(APP_SETTING.SETTING_KEY, TERM_START)
        .set(APP_SETTING.VALUE, date.toString())
        .onConflict(APP_SETTING.SETTING_KEY)
        .doUpdate()
        .set(APP_SETTING.VALUE, date.toString())
        .execute();
  }

  private Optional<String> saved(String key) {
    return dsl.select(APP_SETTING.VALUE)
        .from(APP_SETTING)
        .where(APP_SETTING.SETTING_KEY.eq(key))
        .fetchOptional(APP_SETTING.VALUE);
  }
}
