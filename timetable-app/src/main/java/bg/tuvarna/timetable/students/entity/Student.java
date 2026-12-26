package bg.tuvarna.timetable.students.entity;

import bg.tuvarna.timetable.planning.entity.StudentGroup;

/**
 * A faculty number and the subgroup the student attends (ticket #42). No name or other data.
 *
 * @param facultyNumber the number, upper case
 * @param group the subgroup
 */
public record Student(String facultyNumber, StudentGroup group) {

  /** The subgroup as stored: {@link StudentGroup#key()}. */
  public String groupKey() {
    return group.key();
  }

  /** The subgroup from its stored key, or null when the key is not one. */
  public static @org.jspecify.annotations.Nullable StudentGroup group(String key) {
    String[] parts = key.split("\\|", -1);
    if (parts.length != 5) {
      return null;
    }
    try {
      return new StudentGroup(
          parts[0], Integer.parseInt(parts[1]), parts[2], parts[3], parts[4]);
    } catch (NumberFormatException e) {
      return null;
    }
  }
}
