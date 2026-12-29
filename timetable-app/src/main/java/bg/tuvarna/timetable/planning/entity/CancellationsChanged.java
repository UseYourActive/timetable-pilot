package bg.tuvarna.timetable.planning.entity;

import java.util.UUID;

/**
 * The CDI event fired in the transaction that records or withdraws that a class is not held on a
 * date (F2): the sheets kept in memory and the calendar files of the dataset's timetables are out
 * of date. A repeated request that changes nothing fires none.
 *
 * @param datasetId the dataset of the record
 */
public record CancellationsChanged(UUID datasetId) {}
