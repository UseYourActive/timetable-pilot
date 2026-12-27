package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonChange;
import bg.tuvarna.timetable.planning.entity.LessonChange.Kind;
import bg.tuvarna.timetable.planning.entity.LessonChange.Placement;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.TimetableDiff;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Compares two timetables of the same dataset class by class (F2, F14): which classes moved, were
 * added or were removed. Only the day, hour, date and room count; a pin alone is no change.
 */
public final class TimetableChanges {

  private TimetableChanges() {}

  /**
   * The classes of {@code newer} that differ from {@code older}.
   *
   * @param against the id of the older timetable, kept in the answer
   */
  public static TimetableDiff compare(Timetable older, Timetable newer, UUID against) {
    Map<String, Lesson> before = placed(older);
    Map<String, Lesson> after = placed(newer);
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
