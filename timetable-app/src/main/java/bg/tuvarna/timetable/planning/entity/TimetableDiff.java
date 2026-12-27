package bg.tuvarna.timetable.planning.entity;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * The classes that differ between a timetable and an older one of the same dataset, and the
 * teachers and whole groups they touch (F2, F14).
 *
 * @param against the timetable compared with; null when there was none
 * @param lines the changed classes, in {@link LessonChange#ORDER}
 */
public record TimetableDiff(@Nullable UUID against, List<LessonChange> lines) {

  public TimetableDiff {
    lines = lines.stream().sorted(LessonChange.ORDER).toList();
  }

  /** Nothing to compare with. */
  public static TimetableDiff none() {
    return new TimetableDiff(null, List.of());
  }

  /** Distinct teachers of the changed classes. */
  public int teachers() {
    return byTeacher().size();
  }

  /** Distinct whole groups of the changed classes: subgroups of one group count once. */
  public int groups() {
    return byGroup().size();
  }

  /** Changed classes per teacher, sorted by name, then id. */
  public Map<Teacher, Integer> byTeacher() {
    Map<String, Teacher> teachers = new TreeMap<>();
    Map<String, Integer> counts = new TreeMap<>();
    for (LessonChange line : lines) {
      Teacher teacher = line.spec().teacher();
      String key = teacher.name() + "|" + teacher.id();
      teachers.putIfAbsent(key, teacher);
      counts.merge(key, 1, Integer::sum);
    }
    Map<Teacher, Integer> result = new LinkedHashMap<>();
    counts.forEach((key, count) -> result.put(teachers.get(key), count));
    return result;
  }

  /**
   * Changed classes per whole group, keyed by {@link StudentGroup#cohortKey()} and sorted by it; a
   * class of two subgroups of one group counts once for it.
   */
  public Map<String, Cohort> byGroup() {
    Map<String, Cohort> result = new TreeMap<>();
    for (LessonChange line : lines) {
      Map<String, StudentGroup> cohorts = new TreeMap<>();
      line.spec().groups().forEach(group -> cohorts.putIfAbsent(group.cohortKey(), group));
      cohorts.forEach((key, group) ->
          result.merge(
              key, new Cohort(group, 1), (old, one) -> new Cohort(old.group(), old.count() + 1)));
    }
    return result;
  }

  /**
   * A whole group and its number of changed classes.
   *
   * @param group one of its subgroups; only the specialty, course, language and group matter
   * @param count changed classes
   */
  public record Cohort(StudentGroup group, int count) {

    /** Such as "Софтуерни и интернет технологии 1к. гр. 1". */
    public String label() {
      return group.specialty()
          + " "
          + group.course()
          + "к. гр. "
          + group.group()
          + ("BULGARIAN".equals(group.language()) ? "" : " (" + group.language() + ")");
    }
  }
}
