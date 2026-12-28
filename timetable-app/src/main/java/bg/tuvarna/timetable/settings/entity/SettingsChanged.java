package bg.tuvarna.timetable.settings.entity;

/**
 * The CDI event fired after the first teaching day, the part-time period or the academic calendar
 * was saved: everything built from the dates of a timetable (its sheets kept in memory, ticket
 * #423) is out of date.
 */
public record SettingsChanged() {}
