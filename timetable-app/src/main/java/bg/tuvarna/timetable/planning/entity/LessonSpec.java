package bg.tuvarna.timetable.planning.entity;

import java.util.List;
import java.util.Map;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/**
 * The fixed facts of one weekly class, derived from one or more perfokarta rows.
 *
 * @param id stable id, derived from the perfokarta id and the rows the class comes from
 * @param subject discipline name
 * @param teacher who teaches it
 * @param type lecture, seminar, lab or sport
 * @param groups the subgroups that attend, sorted
 * @param hours length in academic hours (R2, R3)
 * @param weeks the weeks it runs in, for the groups with the longest term
 * @param lastTermWeek the last week of the longest term among the groups (R2, R3: 10 when all of
 *     them are maritime or in the final year)
 * @param shorterTerms the last week of the groups whose term ends before {@code lastTermWeek};
 *     empty when all groups have the same term
 * @param studentCount expected students
 * @param requiredRoomType the room type, or null when the perfokarta names the allowed rooms
 * @param allowedRoomIds the rooms named in the perfokarta; empty means any room of the type
 * @param needsProjector multimedia needed (R12)
 * @param needsPc a computer needed in the room because the teacher brings none (R12)
 * @param roomRequest the room text as written in the perfokarta
 * @param semester the semester label, such as ЗИМЕН
 * @param academicYear such as 2026/2027
 */
public record LessonSpec(
    String id,
    String subject,
    Teacher teacher,
    LessonType type,
    List<StudentGroup> groups,
    int hours,
    WeekSet weeks,
    int lastTermWeek,
    Map<StudentGroup, Integer> shorterTerms,
    int studentCount,
    @Nullable RoomType requiredRoomType,
    Set<String> allowedRoomIds,
    boolean needsProjector,
    boolean needsPc,
    String roomRequest,
    String semester,
    String academicYear) {

  public LessonSpec {
    groups = groups.stream().sorted().toList();
    allowedRoomIds = Set.copyOf(allowedRoomIds);
    shorterTerms = Map.copyOf(shorterTerms);
    if (hours < 1) {
      throw new IllegalArgumentException("A class needs at least one hour: " + id);
    }
  }

  /**
   * The weeks in which this group attends: those of the class up to the end of the group's own term
   * (R2, R3). Empty when the class starts after it.
   */
  public WeekSet weeksOf(StudentGroup group) {
    Integer lastWeek = shorterTerms.get(group);
    return lastWeek == null ? weeks : weeks.intersect(WeekSet.range(1, lastWeek));
  }

  /** True when the room satisfies the type, capacity, multimedia and named-room needs (R12). */
  public boolean accepts(Room room) {
    return (requiredRoomType == null || requiredRoomType == room.type())
        && (allowedRoomIds.isEmpty() || allowedRoomIds.contains(room.id()))
        && room.capacity() >= studentCount
        && (!needsProjector || room.hasProjector())
        && (!needsPc || room.hasPc());
  }

  /** The same class taught by {@code other}, such as the teacher with entered availability. */
  public LessonSpec withTeacher(Teacher other) {
    return new LessonSpec(
        id,
        subject,
        other,
        type,
        groups,
        hours,
        weeks,
        lastTermWeek,
        shorterTerms,
        studentCount,
        requiredRoomType,
        allowedRoomIds,
        needsProjector,
        needsPc,
        roomRequest,
        semester,
        academicYear);
  }
}
