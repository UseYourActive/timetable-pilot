package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.List;
import java.util.Locale;

/**
 * How often the subgroups and the teachers have to change building between two weekly classes that
 * follow each other directly (#885), counted without weights and on its own, not with the rule R19.
 *
 * <p>A pair is one subgroup (or teacher) and two classes on one day, the second starting in the
 * hour in which the first ends, in at least one common week, both in a room with a building. Two
 * classes with lunch between them are no pair.
 */
record BuildingChanges(Pairs groups, Pairs teachers) {

  /**
   * Pairs of classes.
   *
   * @param changes those of them in two buildings
   * @param all every pair
   */
  record Pairs(int changes, int all) {

    /** The changes in percent of all pairs; 0 without any pair. */
    double share() {
      return all == 0 ? 0 : 100.0 * changes / all;
    }

    @Override
    public String toString() {
      return String.format(Locale.ROOT, "%d of %d (%.1f %%)", changes, all, share());
    }
  }

  static BuildingChanges of(Timetable timetable) {
    List<Lesson> lessons =
        timetable.getLessons().stream()
            .filter(l -> l.isAssigned() && !l.isDated() && l.assignedRoom().building() != null)
            .toList();
    int groupChanges = 0;
    int groupPairs = 0;
    int teacherChanges = 0;
    int teacherPairs = 0;
    for (Lesson first : lessons) {
      for (Lesson second : lessons) {
        if (first.getDay() != second.getDay()
            || first.getEndHour() != second.getStartHour()
            || first.getEndHour() == TimeGrid.LAST_HOUR_BEFORE_LUNCH + 1) {
          continue;
        }
        int groups = commonGroups(first, second);
        int teachers = sameTeacher(first, second) ? 1 : 0;
        groupPairs += groups;
        teacherPairs += teachers;
        if (!first.assignedRoom().building().equals(second.assignedRoom().building())) {
          groupChanges += groups;
          teacherChanges += teachers;
        }
      }
    }
    return new BuildingChanges(
        new Pairs(groupChanges, groupPairs), new Pairs(teacherChanges, teacherPairs));
  }

  private static int commonGroups(Lesson first, Lesson second) {
    int common = 0;
    for (StudentGroup group : first.getGroups()) {
      if (second.getGroups().contains(group)
          && first.getSpec().weeksOf(group).overlaps(second.getSpec().weeksOf(group))) {
        common++;
      }
    }
    return common;
  }

  private static boolean sameTeacher(Lesson first, Lesson second) {
    return first.getTeacher().id().equals(second.getTeacher().id())
        && first.getWeeks().overlaps(second.getWeeks());
  }
}
