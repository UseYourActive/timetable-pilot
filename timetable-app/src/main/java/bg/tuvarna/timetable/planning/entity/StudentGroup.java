package bg.tuvarna.timetable.planning.entity;

/**
 * A subgroup of students: the smallest unit that attends classes together.
 *
 * <p>The perfokarta label "1а" means group 1, subgroup а. A subgroup is only unique together with
 * its specialty, course and teaching language (English-taught cohorts are different students).
 *
 * @param specialty specialty name
 * @param course year of study, 1-based
 * @param language teaching language, such as BULGARIAN
 * @param group group number within the specialty and course, such as "1"
 * @param subgroup subgroup letter, such as "а"
 */
public record StudentGroup(
    String specialty, int course, String language, String group, String subgroup)
    implements Comparable<StudentGroup> {

  /** Identity of the whole group (both subgroups): one timetable sheet. */
  public String cohortKey() {
    return specialty + "|" + course + "|" + language + "|" + group;
  }

  /** Full identity of the subgroup. */
  public String key() {
    return cohortKey() + "|" + subgroup;
  }

  /** Label as written in the perfokarta, such as "1а". */
  public String label() {
    return group + subgroup;
  }

  @Override
  public int compareTo(StudentGroup other) {
    return key().compareTo(other.key());
  }

  @Override
  public String toString() {
    return specialty
        + " "
        + course
        + "к. "
        + label()
        + ("BULGARIAN".equals(language) ? "" : " (" + language + ")");
  }
}
