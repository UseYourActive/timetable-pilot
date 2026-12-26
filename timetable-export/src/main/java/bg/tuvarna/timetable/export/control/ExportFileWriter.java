package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.export.entity.ExportFile;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

/** Stores finished files in {@code export_file}, one per timetable and format (ADR 0009). */
@ApplicationScoped
public class ExportFileWriter {

  static final String UPSERT =
      "insert into export_file (id, timetable_id, format, media_type, content, created_at)"
          + " values (?1, ?2, ?3, ?4, ?5, ?6)"
          + " on conflict (timetable_id, format) do update set media_type = excluded.media_type,"
          + " content = excluded.content, created_at = excluded.created_at";

  private final EntityManager em;

  public ExportFileWriter(EntityManager em) {
    this.em = em;
  }

  /** Stores a file, replacing an earlier one of the same timetable and format. */
  @Transactional
  public void save(ExportFile file) {
    em.createNativeQuery(UPSERT)
        .setParameter(1, UUID.randomUUID())
        .setParameter(2, file.timetableId())
        .setParameter(3, file.format())
        .setParameter(4, file.mediaType())
        .setParameter(5, file.content())
        .setParameter(6, OffsetDateTime.now(ZoneOffset.UTC))
        .executeUpdate();
  }
}
