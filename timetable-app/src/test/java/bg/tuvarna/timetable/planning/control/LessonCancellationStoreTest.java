package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.datasets.control.DatasetStore;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.planning.entity.LessonCancellation;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The records of classes that are not held on one date, in the database (F2). */
@QuarkusTest
@Tag("component")
class LessonCancellationStoreTest {

  private static final LocalDate DATE = LocalDate.of(2026, 9, 15);

  @Inject LessonCancellationStore store;
  @Inject DatasetStore datasets;

  @Test
  void records_come_back_unchanged_by_date_then_by_hour_and_only_for_their_dataset() {
    UUID dataset = dataset();
    LessonCancellation later = record(dataset, "a", DATE.plusDays(1), 1);
    LessonCancellation evening = record(dataset, "b", DATE, 9);
    LessonCancellation morning = record(dataset, "c", DATE, 3);
    List.of(later, evening, morning).forEach(store::save);
    store.save(record(dataset(), "a", DATE, 1));

    assertThat(store.list(dataset)).containsExactly(morning, evening, later);
  }

  @Test
  void saving_a_record_again_changes_only_its_hour() {
    UUID dataset = dataset();
    LessonCancellation first = record(dataset, "a", DATE, 3);
    store.save(first);

    store.save(
        new LessonCancellation(
            first.id(), dataset, "a", DATE, 5, first.createdAt().plusDays(1), "ivan"));

    assertThat(store.list(dataset))
        .containsExactly(
            new LessonCancellation(
                first.id(), dataset, "a", DATE, 5, first.createdAt(), first.createdBy()));
  }

  @Test
  void a_second_record_for_the_same_dataset_class_and_date_is_refused() {
    UUID dataset = dataset();
    LessonCancellation first = record(dataset, "a", DATE, 3);
    store.save(first);

    assertThatThrownBy(() -> store.save(record(dataset, "a", DATE, 5)))
        .isInstanceOf(RuntimeException.class);

    assertThat(store.list(dataset)).containsExactly(first);
  }

  @Test
  void of_two_records_saved_at_once_the_database_keeps_one() throws Exception {
    UUID dataset = dataset();
    CyclicBarrier start = new CyclicBarrier(2);
    int refused = 0;
    try (ExecutorService threads = Executors.newFixedThreadPool(2)) {
      List<Future<?>> saves = new ArrayList<>();
      for (int i = 0; i < 2; i++) {
        saves.add(
            threads.submit(() -> {
              start.await(10, TimeUnit.SECONDS);
              store.save(record(dataset, "a", DATE, 3));
              return null;
            }));
      }
      for (Future<?> save : saves) {
        try {
          save.get(30, TimeUnit.SECONDS);
        } catch (ExecutionException e) {
          refused++;
        }
      }
    }

    assertThat(refused).isEqualTo(1);
    assertThat(store.list(dataset)).hasSize(1);
  }

  @Test
  void only_a_record_of_the_dataset_is_deleted() {
    UUID dataset = dataset();
    LessonCancellation first = record(dataset, "a", DATE, 3);
    store.save(first);

    assertThat(store.delete(dataset(), first.id())).isFalse();
    assertThat(store.list(dataset)).containsExactly(first);
    assertThat(store.delete(dataset, first.id())).isTrue();
    assertThat(store.list(dataset)).isEmpty();
    assertThat(store.delete(dataset, first.id())).isFalse();
  }

  private static LessonCancellation record(
      UUID dataset, String lessonId, LocalDate date, int startHour) {
    return new LessonCancellation(
        UUID.randomUUID(),
        dataset,
        lessonId,
        date,
        startHour,
        OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
        "maria");
  }

  private UUID dataset() {
    DatasetInfo info =
        new DatasetInfo(
            UUID.randomUUID(),
            "cancellations",
            OffsetDateTime.now(ZoneOffset.UTC),
            new ImportCounts(0, 0, 0, 0, 0, 0, 0, 0),
            List.of());
    datasets.save(info, "{\"teachers\":[]}");
    return info.id();
  }
}
