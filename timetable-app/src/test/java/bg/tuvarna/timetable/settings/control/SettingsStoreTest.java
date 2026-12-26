package bg.tuvarna.timetable.settings.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.time.LocalDate;
import java.util.Set;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The first teaching day, read and saved through Hibernate ORM with Panache. */
@QuarkusTest
@Tag("component")
class SettingsStoreTest {

  @Inject SettingsStore store;
  @Inject AppSettingRepository settings;

  @AfterEach
  void forget_the_saved_date() {
    QuarkusTransaction.requiringNew()
        .run(() -> {
          settings.deleteById(SettingsStore.TERM_START);
          settings.deleteById(SettingsStore.PART_TIME_START);
          settings.deleteById(SettingsStore.PART_TIME_END);
          settings.deleteById(SettingsStore.PART_TIME_HOLIDAYS);
        });
  }

  @Test
  void the_part_time_period_defaults_to_the_official_sheets_and_can_be_saved() {
    forget_the_saved_date();
    PartTimePeriod configured = store.partTimePeriod();
    assertThat(configured.start()).isEqualTo(LocalDate.parse("2026-08-31"));
    assertThat(configured.end()).isEqualTo(LocalDate.parse("2026-09-19"));
    assertThat(configured.holidays()).containsExactly(LocalDate.parse("2026-09-07"));
    assertThat(store.partTimeDefault()).isEqualTo(configured);

    PartTimePeriod chosen =
        new PartTimePeriod(
            LocalDate.parse("2027-01-11"),
            LocalDate.parse("2027-01-30"),
            Set.of(LocalDate.parse("2027-01-20"), LocalDate.parse("2027-01-21")));
    store.savePartTimePeriod(chosen);
    assertThat(store.partTimePeriod()).isEqualTo(chosen);
  }

  @Test
  void the_configured_default_applies_when_nothing_is_saved() {
    forget_the_saved_date();

    assertThat(store.termStart()).isEqualTo(LocalDate.parse("2026-09-14"));
    assertThat(store.termStartDefault()).isEqualTo(LocalDate.parse("2026-09-14"));
  }

  @Test
  void a_saved_date_is_returned_by_a_new_read_and_can_be_replaced() {
    store.saveTermStart(LocalDate.parse("2026-09-21"));
    assertThat(store.termStart()).isEqualTo(LocalDate.parse("2026-09-21"));

    store.saveTermStart(LocalDate.parse("2026-10-05"));
    assertThat(store.termStart()).isEqualTo(LocalDate.parse("2026-10-05"));
    assertThat(QuarkusTransaction.requiringNew().call(() -> settings.count())).isEqualTo(1);
  }
}
