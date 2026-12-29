package bg.tuvarna.timetable.settings.entity;

/**
 * The CDI event fired in the transaction that changes the first teaching day, the part-time period
 * or the academic calendar: everything built from the dates of a timetable (its sheets kept in
 * memory, ticket #423, and its export files, ticket #543) is out of date. Saving equal values fires
 * none.
 */
public record SettingsChanged() {}
