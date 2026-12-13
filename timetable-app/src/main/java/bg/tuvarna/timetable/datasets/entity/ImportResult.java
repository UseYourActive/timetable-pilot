package bg.tuvarna.timetable.datasets.entity;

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
 */
public record ImportResult(
    List<LessonSpec> lessons,
    List<Teacher> teachers,
    List<CourseProjectItem> courseProjects,
    ImportCounts counts,
    List<String> warnings) {

  public ImportResult {
    lessons = List.copyOf(lessons);
    teachers = List.copyOf(teachers);
    courseProjects = List.copyOf(courseProjects);
    warnings = List.copyOf(warnings);
  }
}
