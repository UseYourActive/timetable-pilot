package bg.tuvarna.timetable.export.entity;

import java.util.UUID;

/**
 * The iCalendar file of one group or teacher in one finished run (ticket #40).
 *
 * @param timetableId the run it shows
 * @param key stable name of the calendar, the same in every run, so its subscription address stays
 * @param name shown as the calendar's name
 * @param content the RFC 5545 file
 */
public record CalendarFile(UUID timetableId, String key, String name, String content) {}
