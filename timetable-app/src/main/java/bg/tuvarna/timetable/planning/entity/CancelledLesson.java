package bg.tuvarna.timetable.planning.entity;

import org.jspecify.annotations.Nullable;

/**
 * A stored cancellation as one timetable sees it.
 *
 * @param stored the record
 * @param lesson the class in that timetable; null when the import no longer has it
 * @param reason why the record does not apply to the timetable, in Bulgarian; null when it applies
 */
public record CancelledLesson(
    LessonCancellation stored, @Nullable Lesson lesson, @Nullable String reason) {

  /** Whether the class is really not held on the date in that timetable. */
  public boolean applies() {
    return reason == null;
  }
}
