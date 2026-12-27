package bg.tuvarna.timetable.export.entity;

import java.util.UUID;

/**
 * The iCalendar file of one group or examiner in one solved exam schedule (ticket #258).
 *
 * @param examScheduleId the exam run it shows
 * @param key stable name of the calendar, the same for every run of the same kind of session
 * @param name shown as the calendar's name
 * @param content the RFC 5545 file
 */
public record ExamCalendarFile(UUID examScheduleId, String key, String name, String content) {}
