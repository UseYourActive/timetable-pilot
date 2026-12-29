package bg.tuvarna.timetable.datasets.entity;

import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Teacher;
import java.util.List;

/**
 * What an export turns into: the weekly classes to place, plus everything listed separately.
 *
 * @param lessons full-time weekly classes
 * @param teachers every teacher, with their fixed commitments
 * @param courseProjects course projects
 * @param counts sizes
 * @param warnings data problems found while reading
 * @param specialties sheet codes and streams of the specialties
 * @param absences one-off dated absences of teachers (need substitutes, do not block the week)
 * @param partTimeLessons part-time sessions, planned on the dates of a period (R9)
 * @param commitments weekly commitments of the teachers with their notes, for staff only (R11)
 */
public record ImportResult(
    List<LessonSpec> lessons,
    List<Teacher> teachers,
    List<CourseProjectItem> courseProjects,
    ImportCounts counts,
    List<String> warnings,
    List<SpecialtyInfo> specialties,
    List<DatedAbsence> absences,
    List<LessonSpec> partTimeLessons,
    List<WeeklyCommitment> commitments) {

  /** A result without the notes of the commitments. */
  public ImportResult(
      List<LessonSpec> lessons,
      List<Teacher> teachers,
      List<CourseProjectItem> courseProjects,
      ImportCounts counts,
      List<String> warnings,
      List<SpecialtyInfo> specialties,
      List<DatedAbsence> absences,
      List<LessonSpec> partTimeLessons) {
    this(
        lessons,
        teachers,
        courseProjects,
        counts,
        warnings,
        specialties,
        absences,
        partTimeLessons,
        List.of());
  }

  /** A result without part-time classes. */
  public ImportResult(
      List<LessonSpec> lessons,
      List<Teacher> teachers,
      List<CourseProjectItem> courseProjects,
      ImportCounts counts,
      List<String> warnings,
      List<SpecialtyInfo> specialties,
      List<DatedAbsence> absences) {
    this(lessons, teachers, courseProjects, counts, warnings, specialties, absences, List.of());
  }

  public ImportResult {
    lessons = List.copyOf(lessons);
    teachers = List.copyOf(teachers);
    courseProjects = List.copyOf(courseProjects);
    warnings = List.copyOf(warnings);
    specialties = List.copyOf(specialties);
    absences = List.copyOf(absences);
    partTimeLessons = List.copyOf(partTimeLessons);
    commitments = List.copyOf(commitments);
  }
}
