package bg.tuvarna.timetable.exams.entity;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Which weekly timetable an exam run was planned around and what could not be checked (F13, F15).
 *
 * @param state whether the rules E17 and E18 had classes to check
 * @param timetable the weekly timetable; empty when there was none or it was not recorded
 * @param classes how many different classes of it are held on the exam days
 * @param uncheckedExaminers the examiners whose classes are not known, by name; only for {@link
 *     State#CHECKED}
 */
public record WeeklyCheck(
    State state,
    @Nullable Source timetable,
    int classes,
    List<UncheckedExaminer> uncheckedExaminers) {

  public WeeklyCheck {
    uncheckedExaminers = List.copyOf(uncheckedExaminers);
  }

  /** What the run knew about the weekly classes. */
  public enum State {
    /** The run was planned around the classes of the timetable. */
    CHECKED,
    /** The timetable has no class on an exam day. */
    NO_CLASSES,
    /** No weekly timetable was published when the run started. */
    NO_TIMETABLE,
    /** The run is older than the record of its weekly timetable. */
    NOT_RECORDED
  }

  /**
   * The weekly timetable as it was when the run started.
   *
   * @param id its id
   * @param name the name of its import
   * @param publishedAt when it was published
   */
  public record Source(UUID id, String name, OffsetDateTime publishedAt) {}

  /** The answer for a run without a record. */
  public static WeeklyCheck notRecorded() {
    return new WeeklyCheck(State.NOT_RECORDED, null, 0, List.of());
  }
}
