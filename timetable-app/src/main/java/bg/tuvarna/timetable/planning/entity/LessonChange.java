package bg.tuvarna.timetable.planning.entity;

import java.util.Comparator;
import java.util.Objects;
import org.jspecify.annotations.Nullable;

/**
 * One class that differs between two timetables (F2, F14).
 *
 * @param spec the fixed facts of the class: in the newer timetable, or in the older when removed
 * @param kind moved, added or removed
 * @param before where it was in the older timetable; null when added
 * @param after where it is in the newer timetable; null when removed
 */
public record LessonChange(
    LessonSpec spec, Kind kind, @Nullable Placement before, @Nullable Placement after) {

  /** Teacher name, then day, start hour and date of the newer place (else the older), then id. */
  public static final Comparator<LessonChange> ORDER =
      Comparator.<LessonChange, String>comparing(change -> change.spec().teacher().name())
          .thenComparing(change -> change.place().timeslot().day())
          .thenComparingInt(change -> change.place().timeslot().startHour())
          .thenComparing(
              change -> change.place().timeslot().date(),
              Comparator.nullsFirst(Comparator.naturalOrder()))
          .thenComparing(change -> change.spec().id());

  /** What happened to the class. */
  public enum Kind {
    /** Placed in both, at another day, hour, date or room. */
    MOVED,
    /** Placed only in the newer timetable. */
    ADDED,
    /** Placed only in the older timetable: unplaced now, or no longer planned. */
    REMOVED
  }

  /**
   * Where a class is in one timetable.
   *
   * @param timeslot day, start hour and, for a part-time class, date
   * @param roomId the room
   */
  public record Placement(Timeslot timeslot, String roomId) {}

  public LessonChange {
    if ((before == null) != (kind == Kind.ADDED) || (after == null) != (kind == Kind.REMOVED)) {
      throw new IllegalArgumentException(kind + " needs the matching places: " + spec.id());
    }
  }

  /** The place the order uses: the newer one, or the older one of a removed class. */
  public Placement place() {
    return Objects.requireNonNull(after == null ? before : after);
  }
}
