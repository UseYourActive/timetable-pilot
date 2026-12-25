package bg.tuvarna.timetable.datasets.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.SqlRecorder;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Datasets kept through Panache: JSONB written and read back unchanged, lists without source. */
@QuarkusTest
@Tag("component")
class DatasetStoreTest {

  @Inject DatasetStore store;
  @Inject DatasetService service;
  @Inject ObjectMapper mapper;

  @Test
  void the_imported_sample_is_read_back_as_the_same_document() throws IOException {
    String sample = Files.readString(Fixtures.SAMPLE, StandardCharsets.UTF_8);
    DatasetInfo info = info("round trip");

    store.save(info, sample);

    String stored = store.source(info.id()).orElseThrow();
    assertThat(mapper.readTree(stored)).isEqualTo(mapper.readTree(sample));
  }

  @Test
  void an_import_through_the_service_stores_the_export_and_its_summary() throws IOException {
    PerfokartaExport export = Fixtures.sampleExport();

    DatasetInfo imported = service.importExport(export, "service round trip");

    // Postgres rounds to the microsecond; the rest is read back exactly as it was imported.
    DatasetInfo stored = store.find(imported.id()).orElseThrow();
    assertThat(stored.importedAt()).isCloseTo(imported.importedAt(), within(1, ChronoUnit.MICROS));
    assertThat(
            new DatasetInfo(
                stored.id(),
                stored.name(),
                imported.importedAt(),
                stored.counts(),
                stored.warnings()))
        .isEqualTo(imported);
    String source = store.source(imported.id()).orElseThrow();
    assertThat(mapper.readValue(source, PerfokartaExport.class)).isEqualTo(export);
  }

  @Test
  void the_summary_is_read_back_unchanged() {
    DatasetInfo info = info("summary");

    store.save(info, "{\"teachers\":[]}");

    assertThat(store.find(info.id())).contains(info);
    assertThat(store.list()).contains(info);
  }

  @Test
  void listing_datasets_does_not_select_the_source_document() {
    store.save(info("listed"), "{\"teachers\":[]}");

    SqlRecorder.start();
    List<DatasetInfo> listed;
    try {
      listed = store.list();
      store.find(listed.getFirst().id());
    } finally {
      List<String> statements = SqlRecorder.stop();
      assertThat(statements).isNotEmpty();
      assertThat(statements)
          .noneMatch(sql -> sql.toLowerCase(Locale.ROOT).matches("(?s).*\\bsource\\b.*"));
    }
    assertThat(listed).isNotEmpty();
  }

  @Test
  void an_unknown_dataset_has_no_source() {
    assertThat(store.source(UUID.randomUUID())).isEmpty();
    assertThat(store.find(UUID.randomUUID())).isEmpty();
  }

  private static DatasetInfo info(String name) {
    return new DatasetInfo(
        UUID.randomUUID(),
        name,
        OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MICROS),
        new ImportCounts(1, 2, 3, 2, 1, 4, 5, 6),
        List.of("first warning", "втора"));
  }
}
