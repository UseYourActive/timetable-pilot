package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonChange;
import bg.tuvarna.timetable.planning.entity.LessonChange.Kind;
import bg.tuvarna.timetable.planning.entity.LessonChange.Placement;
import bg.tuvarna.timetable.planning.entity.LessonMatches;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableDiff;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Compares two timetables class by class (F2, F14): which classes moved, were added or were
 * removed. Only the day, hour, date and room count; a pin alone is no change.
 */
public final class TimetableChanges {

  private TimetableChanges() {}

  /**
   * The classes of {@code newer} that differ from {@code older}, a timetable of the same dataset.
   *
   * @param against the id of the older timetable, kept in the answer
   */
  public static TimetableDiff compare(Timetable older, Timetable newer, UUID against) {
    return compare(placed(older), placed(newer), against);
  }

  /**
   * The weekly classes of {@code newer} that differ from {@code older}, a timetable of another
   * import. A class without a pair is added or removed; part-time classes are left out.
   *
   * @param matches the pairs of the weekly classes of both imports
   * @param against the id of the older timetable, kept in the answer
   */
  public static TimetableDiff compare(
      Timetable older, Timetable newer, LessonMatches matches, UUID against) {
    Map<String, Lesson> before = new LinkedHashMap<>();
    placed(older)
        .forEach((id, lesson) -> {
          if (lesson.slot().date() == null) {
            before.put("older|" + id, lesson);
          }
        });
    Map<String, Lesson> after = new LinkedHashMap<>();
    placed(newer)
        .forEach((id, lesson) -> {
          if (lesson.slot().date() == null) {
            // The same id can be another class in each import, so only a pair shares its key.
            String olderId = matches.olderId(id);
            after.put(olderId == null ? "newer|" + id : "older|" + olderId, lesson);
          }
        });
    return compare(before, after, against);
  }

  /** Compares placed classes; the same key is the same class. */
  private static TimetableDiff compare(
      Map<String, Lesson> before, Map<String, Lesson> after, UUID against) {
    List<LessonChange> lines = new ArrayList<>();
    after.forEach((id, lesson) -> {
      Lesson old = before.get(id);
      Placement now = placement(lesson);
      if (old == null) {
        lines.add(new LessonChange(lesson.getSpec(), Kind.ADDED, null, now));
      } else if (!placement(old).equals(now)) {
        lines.add(new LessonChange(lesson.getSpec(), Kind.MOVED, placement(old), now));
      }
    });
    before.forEach((id, lesson) -> {
      if (!after.containsKey(id)) {
        lines.add(new LessonChange(lesson.getSpec(), Kind.REMOVED, placement(lesson), null));
      }
    });
    return new TimetableDiff(against, lines);
  }

  private static Map<String, Lesson> placed(Timetable timetable) {
    Map<String, Lesson> result = new LinkedHashMap<>();
    for (Lesson lesson : timetable.getLessons()) {
      if (lesson.isAssigned()) {
        result.put(lesson.getId(), lesson);
      }
    }
    return result;
  }

  private static Placement placement(Lesson lesson) {
    return new Placement(lesson.slot(), lesson.assignedRoom().id());
  }
}
