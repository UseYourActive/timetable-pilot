package bg.tuvarna.timetable.datasets.control;

import static bg.tuvarna.timetable.db.Tables.DATASET;

import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.db.tables.records.DatasetRecord;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.jooq.DSLContext;
import org.jooq.JSON;

/** Imported exports: the source document as-is, plus a summary. */
@ApplicationScoped
public class DatasetStore {

  /** The stored summary of an import. */
  record Summary(ImportCounts counts, List<String> warnings) {}

  private final DSLContext dsl;
  private final ObjectMapper mapper;

  public DatasetStore(DSLContext dsl, ObjectMapper mapper) {
    this.dsl = dsl;
    this.mapper = mapper;
  }

  public void save(DatasetInfo info, String sourceJson) {
    dsl.insertInto(DATASET)
        .set(DATASET.ID, info.id())
        .set(DATASET.NAME, info.name())
        .set(DATASET.IMPORTED_AT, info.importedAt())
        .set(DATASET.SOURCE, JSON.valueOf(sourceJson))
        .set(DATASET.SUMMARY, JSON.valueOf(write(new Summary(info.counts(), info.warnings()))))
        .execute();
  }

  /** Newest first. */
  public List<DatasetInfo> list() {
    return dsl.select(DATASET.ID, DATASET.NAME, DATASET.IMPORTED_AT, DATASET.SUMMARY)
        .from(DATASET)
        .orderBy(DATASET.IMPORTED_AT.desc())
        .fetch(r -> info(r.value1(), r.value2(), r.value3(), r.value4()));
  }

  public Optional<DatasetInfo> find(UUID id) {
    return dsl.selectFrom(DATASET).where(DATASET.ID.eq(id)).fetchOptional(this::info);
  }

  /** The source document. */
  public Optional<String> source(UUID id) {
    return dsl.select(DATASET.SOURCE)
        .from(DATASET)
        .where(DATASET.ID.eq(id))
        .fetchOptional(DATASET.SOURCE)
        .map(JSON::data);
  }

  private DatasetInfo info(DatasetRecord r) {
    return info(r.getId(), r.getName(), r.getImportedAt(), r.getSummary());
  }

  private DatasetInfo info(UUID id, String name, java.time.OffsetDateTime at, JSON summaryJson) {
    try {
      Summary summary = mapper.readValue(summaryJson.data(), Summary.class);
      return new DatasetInfo(id, name, at, summary.counts(), summary.warnings());
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }

  private String write(Object value) {
    try {
      return mapper.writeValueAsString(value);
    } catch (JsonProcessingException e) {
      throw new UncheckedIOException(e);
    }
  }
}
