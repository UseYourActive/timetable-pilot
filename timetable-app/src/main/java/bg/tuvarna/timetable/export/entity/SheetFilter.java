package bg.tuvarna.timetable.export.entity;

import org.jspecify.annotations.Nullable;

/**
 * Search and filter criteria; every non-null criterion must hold.
 *
 * @param teacherId keep only this teacher's classes
 * @param specialty exact specialty name
 * @param course year of study
 * @param group group number
 * @param query free text matched against subject, teacher, room and specialty
 */
public record SheetFilter(
    @Nullable String teacherId,
    @Nullable String specialty,
    @Nullable Integer course,
    @Nullable String group,
    @Nullable String query) {

  public static SheetFilter none() {
    return new SheetFilter(null, null, null, null, null);
  }
}
