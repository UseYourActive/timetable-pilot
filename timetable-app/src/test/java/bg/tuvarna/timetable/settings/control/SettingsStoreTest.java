package bg.tuvarna.timetable.settings.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.planning.entity.PartTimePeriod;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import bg.tuvarna.timetable.settings.entity.NonTeachingDay;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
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
  @Inject CalendarStore calendar;

  @AfterEach
  void forget_the_saved_date() {
    QuarkusTransaction.requiringNew()
        .run(() -> {
          settings.deleteById(SettingsStore.TERM_START);
          settings.deleteById(SettingsStore.PART_TIME_START);
          settings.deleteById(SettingsStore.PART_TIME_END);
        });
  }

  @Test
  void the_part_time_period_defaults_to_the_official_sheets_and_can_be_saved() {
    forget_the_saved_date();
    PartTimePeriod configured = store.partTimePeriod();
    assertThat(configured.start()).isEqualTo(LocalDate.parse("2026-08-31"));
    assertThat(configured.end()).isEqualTo(LocalDate.parse("2026-09-19"));
    // Unification Day and its moved holiday come from the seeded academic calendar.
    // The holidays are a Set.copyOf, whose order changes from one JVM run to the next.
    assertThat(configured.holidays())
        .containsExactlyInAnyOrder(LocalDate.parse("2026-09-06"), LocalDate.parse("2026-09-07"));

    store.savePartTimePeriod(LocalDate.parse("2027-01-11"), LocalDate.parse("2027-01-30"));
    assertThat(store.partTimePeriod())
        .isEqualTo(
            new PartTimePeriod(
                LocalDate.parse("2027-01-11"), LocalDate.parse("2027-01-30"), Set.of()));
  }

  @Test
  void the_free_part_time_days_are_the_non_teaching_days_of_the_calendar() {
    AcademicCalendar before = calendar.calendar();
    try {
      List<NonTeachingDay> days = new ArrayList<>(before.days());
      days.add(
          new NonTeachingDay(
              "Сесия", LocalDate.parse("2027-01-20"), LocalDate.parse("2027-01-21")));
      calendar.replace(days);
      store.savePartTimePeriod(LocalDate.parse("2027-01-11"), LocalDate.parse("2027-01-30"));

      assertThat(store.partTimePeriod().holidays())
          .containsExactlyInAnyOrder(LocalDate.parse("2027-01-20"), LocalDate.parse("2027-01-21"));
    } finally {
      calendar.replace(before.days());
    }
  }

  @Test
  void a_reversed_period_is_refused() {
    assertThatThrownBy(() ->
            store.savePartTimePeriod(LocalDate.parse("2027-01-30"), LocalDate.parse("2027-01-11")))
        .isInstanceOf(IllegalArgumentException.class);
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
