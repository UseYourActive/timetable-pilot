package bg.tuvarna.timetable.datasets.control;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * A {@link DatasetRow} without its source document: what lists and lookups need.
 *
 * @param id id
 * @param name display name
 * @param importedAt when it was imported
 * @param summary the stored summary as JSON
 */
record DatasetListing(UUID id, String name, OffsetDateTime importedAt, String summary) {}
