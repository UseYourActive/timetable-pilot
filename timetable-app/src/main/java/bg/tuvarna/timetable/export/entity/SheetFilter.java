package bg.tuvarna.timetable.export.entity;

import org.jspecify.annotations.Nullable;

/**
 * Search and filter criteria of F11; every non-null, non-blank criterion must hold.
 *
 * <p>Specialty, course, group, study form and academic year select whole sheets. Teacher,
 * department, faculty and free text also narrow a sheet to the classes they match; department and
 * faculty are those of the teacher (perfokarta {@code departmentName} and {@code facultyName}),
 * since the export names no department or faculty for a specialty.
 *
 * @param teacherId keep only this teacher's classes
 * @param specialty exact specialty name
 * @param course year of study
 * @param group group number
 * @param query free text matched against subject, teacher, room and specialty
 * @param studyForm {@code FULL_TIME} or {@code PART_TIME}
 * @param academicYear such as 2026/2027
 * @param department keep only classes of teachers of this department
 * @param faculty keep only classes of teachers of this faculty
 */
public record SheetFilter(
    @Nullable String teacherId,
    @Nullable String specialty,
    @Nullable Integer course,
    @Nullable String group,
    @Nullable String query,
    @Nullable String studyForm,
    @Nullable String academicYear,
    @Nullable String department,
    @Nullable String faculty) {

  /** The filter of teacher, specialty, course, group and free text only. */
  public SheetFilter(
      @Nullable String teacherId,
      @Nullable String specialty,
      @Nullable Integer course,
      @Nullable String group,
      @Nullable String query) {
    this(teacherId, specialty, course, group, query, null, null, null, null);
  }

  public static SheetFilter none() {
    return new SheetFilter(null, null, null, null, null);
  }

  /** True when no criterion is set. */
  public boolean isEmpty() {
    return blank(teacherId)
        && blank(specialty)
        && course == null
        && blank(group)
        && blank(query)
        && blank(studyForm)
        && blank(academicYear)
        && blank(department)
        && blank(faculty);
  }

  /** True when the value is null or blank, so the criterion is not set. */
  public static boolean blank(@Nullable String value) {
    return value == null || value.isBlank();
  }
}
