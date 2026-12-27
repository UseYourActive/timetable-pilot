package bg.tuvarna.timetable.export.entity;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * The iCalendar file of one student group or examiner in one finished exam run (F8, F12, tickets
 * #258 and #259), written by the export service.
 *
 * @param examScheduleId the exam run it shows
 * @param key stable name, the same in every run of the same kind of session ({@code exam-group-…},
 *     {@code exam-teacher-…})
 * @param name the group or examiner
 * @param content the RFC 5545 file
 * @param createdAt when it was stored
 */
public record ExamCalendarFile(
    UUID examScheduleId, String key, String name, String content, OffsetDateTime createdAt) {

  /** Prefix of the keys of group calendars. */
  public static final String GROUP_PREFIX = "exam-group-";

  /** Whether this is a group's calendar rather than an examiner's. */
  public boolean isGroup() {
    return key.startsWith(GROUP_PREFIX);
  }
}
