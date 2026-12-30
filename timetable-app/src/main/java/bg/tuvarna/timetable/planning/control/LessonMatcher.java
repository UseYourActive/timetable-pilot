package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.LessonMatches;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Recognises the weekly classes of an older import in a newer one by their content (F2). The class
 * ids come from row numbers, so after a corrected row the same id can be another class.
 */
public final class LessonMatcher {

  private LessonMatcher() {}

  /** What makes two classes the same; the groups of a class are sorted. */
  private record Content(
      String teacher,
      String subject,
      LessonType type,
      List<StudentGroup> groups,
      WeekSet weeks) {

    static Content of(LessonSpec spec) {
      return new Content(
          teacherOf(spec), spec.subject(), spec.type(), spec.groups(), spec.weeks());
    }

    /**
     * The id of the teacher. The import numbers the teachers of sport by their place in the file,
     * and an entry of the file may have no teacher id: there the name decides.
     */
    private static String teacherOf(LessonSpec spec) {
      Teacher teacher = spec.teacher();
      return spec.type() == LessonType.SPORT || teacher.id().isBlank()
          ? "name|" + teacher.name()
          : "id|" + teacher.id();
    }
  }

  /**
   * Pairs the weekly classes of two imports. Classes with equal content (twins) are paired in the
   * order of the import, first with first; the extra ones stay without a pair.
   */
  public static LessonMatches match(List<LessonSpec> older, List<LessonSpec> newer) {
    Map<Content, Deque<String>> waiting = new HashMap<>();
    for (LessonSpec spec : older) {
      waiting.computeIfAbsent(Content.of(spec), key -> new ArrayDeque<>()).add(spec.id());
    }
    Map<String, String> newerByOlder = new HashMap<>();
    Map<String, String> olderByNewer = new HashMap<>();
    for (LessonSpec spec : newer) {
      Deque<String> twins = waiting.get(Content.of(spec));
      String olderId = twins == null ? null : twins.poll();
      if (olderId != null) {
        newerByOlder.put(olderId, spec.id());
        olderByNewer.put(spec.id(), olderId);
      }
    }
    return new LessonMatches(
        newerByOlder,
        olderByNewer,
        newer.size() - newerByOlder.size(),
        older.size() - newerByOlder.size());
  }
}
