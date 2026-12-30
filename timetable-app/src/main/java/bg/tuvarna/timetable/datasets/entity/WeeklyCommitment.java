package bg.tuvarna.timetable.datasets.entity;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.List;
import java.util.Locale;

/**
 * A weekly commitment of a teacher as it stands in the perfokarta (R11), with the notes the teacher
 * wrote to it. The notes are for staff only: they never reach the timetable or the log.
 *
 * @param teacher teacher name, without outer spaces
 * @param day day of the week
 * @param from start time
 * @param to end time (exclusive)
 * @param kind what the commitment is (perfokarta {@code syvet})
 * @param notes the different notes (perfokarta {@code zabelejka}), in the order of the file
 */
public record WeeklyCommitment(
    String teacher, DayOfWeek day, LocalTime from, LocalTime to, String kind, List<String> notes) {

  private static final String OTHER_WORK = "ДРУГА ЗАЕТОСТ";

  public WeeklyCommitment {
    notes = List.copyOf(notes);
  }

  /** True when staff may decide „Не е заетост“ for it. */
  public boolean liftable() {
    return isLiftable(kind);
  }

  /**
   * True for the kinds staff may lift: other work of the teacher. Councils and unknown kinds always
   * block.
   */
  public static boolean isLiftable(String kind) {
    return kind.strip().toUpperCase(Locale.ROOT).startsWith(OTHER_WORK);
  }
}
