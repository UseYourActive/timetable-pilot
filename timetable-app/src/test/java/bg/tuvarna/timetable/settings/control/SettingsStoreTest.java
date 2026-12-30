package bg.tuvarna.timetable.settings.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.commons.control.SaveLock;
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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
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
  @Inject SaveLock lock;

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
    // A Set has no order of its own, so its content is compared regardless of order.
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

  @Test
  void a_period_of_366_days_is_saved_and_one_of_367_is_refused() {
    LocalDate start = LocalDate.parse("2027-01-11");
    store.savePartTimePeriod(start, start.plusDays(365));
    assertThat(store.partTimePeriod().end()).isEqualTo(start.plusDays(365));

    assertThatThrownBy(() -> store.savePartTimePeriod(start, start.plusDays(366)))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessageContaining("Задочно обучение")
        .hasMessageContaining("366 дни");
    assertThat(store.partTimePeriod().end()).isEqualTo(start.plusDays(365));
  }

  @Test
  void the_default_period_can_be_saved() {
    forget_the_saved_date();
    PartTimePeriod configured = store.partTimePeriod();
    store.savePartTimePeriod(configured.start(), configured.end());
    assertThat(store.partTimePeriod()).isEqualTo(configured);
  }

  @Test
  void a_period_over_the_limit_that_is_already_stored_can_still_be_read() {
    forget_the_saved_date();
    QuarkusTransaction.requiringNew()
        .run(() -> {
          settings.persist(new AppSettingRow(SettingsStore.PART_TIME_START, "2027-01-11"));
          settings.persist(new AppSettingRow(SettingsStore.PART_TIME_END, "2028-01-12"));
        });
    assertThat(store.partTimePeriod().end()).isEqualTo(LocalDate.parse("2028-01-12"));
  }

  /**
   * The start of one save with the end of another is no period, and answered 400 (#772). The store
   * has no observers here: they write an event for every timetable that earlier classes left in the
   * database, 600 times (#964). Made by hand, it has no transactions of its own either.
   */
  @Test
  void a_period_read_during_saves_is_never_a_mix_of_two() throws Exception {
    LocalDate septemberStart = LocalDate.parse("2026-08-31");
    LocalDate septemberEnd = LocalDate.parse("2026-09-19");
    LocalDate januaryStart = LocalDate.parse("2027-01-11");
    LocalDate januaryEnd = LocalDate.parse("2027-01-30");
    SettingsStore quiet =
        new SettingsStore(
            settings, calendar, lock, null, septemberStart, septemberStart, septemberEnd);
    Runnable saveJanuary = () -> quiet.savePartTimePeriod(januaryStart, januaryEnd);
    Runnable saveSeptember = () -> quiet.savePartTimePeriod(septemberStart, septemberEnd);
    QuarkusTransaction.requiringNew().run(saveSeptember);
    try (ExecutorService thread = Executors.newSingleThreadExecutor()) {
      Future<?> saves =
          thread.submit(() -> {
            for (int i = 0; i < 300; i++) {
              QuarkusTransaction.requiringNew().run(saveJanuary);
              QuarkusTransaction.requiringNew().run(saveSeptember);
            }
          });
      do {
        PartTimePeriod read = QuarkusTransaction.requiringNew().call(quiet::partTimePeriod);
        assertThat(read.end())
            .isEqualTo(read.start().equals(januaryStart) ? januaryEnd : septemberEnd);
      } while (!saves.isDone());
      saves.get();
    }
  }
}
