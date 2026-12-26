package bg.tuvarna.timetable.export.entity;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * The iCalendar file of one group or teacher in one finished run (F12, ticket #40), written by the
 * export service.
 *
 * @param timetableId the run it shows
 * @param key stable name, the same in every run of the same data ({@code group-…}, {@code
 *     teacher-…})
 * @param name the group or teacher
 * @param content the RFC 5545 file
 * @param createdAt when it was stored
 */
public record CalendarFile(
    UUID timetableId, String key, String name, String content, OffsetDateTime createdAt) {

  /** Media type of the files. */
  public static final String MEDIA_TYPE = "text/calendar;charset=UTF-8";

  /** Prefix of the keys of group calendars. */
  public static final String GROUP_PREFIX = "group-";

  /** Whether this is a group's calendar rather than a teacher's. */
  public boolean isGroup() {
    return key.startsWith(GROUP_PREFIX);
  }
}
