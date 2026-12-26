package bg.tuvarna.timetable.export.entity;

import java.util.List;
import java.util.Map;

/**
 * The values each filter of F11 offers, all taken from the sheets of a timetable.
 *
 * @param teachers teacher names by id
 * @param specialties specialty names
 * @param courses years of study
 * @param groups group numbers
 * @param studyForms {@code FULL_TIME} and {@code PART_TIME}, as far as present
 * @param academicYears such as 2026/2027
 * @param departments departments of the teachers with classes
 * @param faculties faculties of the teachers with classes
 */
public record FilterValues(
    Map<String, String> teachers,
    List<String> specialties,
    List<Integer> courses,
    List<String> groups,
    List<String> studyForms,
    List<String> academicYears,
    List<String> departments,
    List<String> faculties) {

  public FilterValues {
    teachers = Map.copyOf(teachers);
    specialties = List.copyOf(specialties);
    courses = List.copyOf(courses);
    groups = List.copyOf(groups);
    studyForms = List.copyOf(studyForms);
    academicYears = List.copyOf(academicYears);
    departments = List.copyOf(departments);
    faculties = List.copyOf(faculties);
  }
}
