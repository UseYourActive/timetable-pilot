package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.datasets.entity.DatasetInfo;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Imported exports: the source document as-is, plus a summary. */
@ApplicationScoped
public class DatasetStore {

  /** The stored summary of an import. */
  record Summary(ImportCounts counts, List<String> warnings) {}

  private final DatasetRepository datasets;
  private final ObjectMapper mapper;

  public DatasetStore(DatasetRepository datasets, ObjectMapper mapper) {
    this.datasets = datasets;
    this.mapper = mapper;
  }

  @Transactional
  public void save(DatasetInfo info, String sourceJson) {
    datasets.persist(
        new DatasetRow(
            info.id(),
            info.name(),
            info.importedAt(),
            sourceJson,
            write(new Summary(info.counts(), info.warnings()))));
  }

  /** Newest first. */
  @Transactional
  public List<DatasetInfo> list() {
    return datasets.listings().stream().map(this::info).toList();
  }

  @Transactional
  public Optional<DatasetInfo> find(UUID id) {
    return datasets.listing(id).map(this::info);
  }

  /** The source document. */
  @Transactional
  public Optional<String> source(UUID id) {
    return datasets.source(id);
  }

  private DatasetInfo info(DatasetListing row) {
    try {
      Summary summary = mapper.readValue(row.summary(), Summary.class);
      return new DatasetInfo(
          row.id(), row.name(), row.importedAt(), summary.counts(), summary.warnings());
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
