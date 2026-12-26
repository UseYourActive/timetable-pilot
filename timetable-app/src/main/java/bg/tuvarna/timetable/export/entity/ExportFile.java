package bg.tuvarna.timetable.export.entity;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * A finished export of one timetable in one format (ADR 0009).
 *
 * @param timetableId the run that was exported
 * @param format the format, such as {@link #HTML}
 * @param mediaType the media type to serve it with, such as {@code text/html}
 * @param content the file
 * @param createdAt when the exporter wrote it
 */
public record ExportFile(
    UUID timetableId, String format, String mediaType, String content, OffsetDateTime createdAt) {

  /** The official layout as a standalone HTML document. */
  public static final String HTML = "html";
}
