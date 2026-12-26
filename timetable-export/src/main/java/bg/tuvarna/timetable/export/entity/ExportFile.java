package bg.tuvarna.timetable.export.entity;

import java.util.UUID;

/**
 * A finished export of one timetable in one format (ADR 0009).
 *
 * @param timetableId the run it shows
 * @param format short name of the format, for example {@code html}
 * @param mediaType the media type it is served with
 * @param content the file itself (all formats are text)
 */
public record ExportFile(UUID timetableId, String format, String mediaType, String content) {}
