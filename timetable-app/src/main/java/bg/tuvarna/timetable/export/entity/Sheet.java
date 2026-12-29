package bg.tuvarna.timetable.export.entity;

import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * One official timetable sheet: academic year, semester, course, stream, specialty and group; or
 * the weekly sheet of one room, which leaves course, specialty and group empty.
 *
 * @param key stable key
 * @param academicYear such as 2026/2027
 * @param semester such as ЗИМЕН
 * @param course year of study
 * @param courseRoman course in Roman numerals
 * @param stream stream (поток); not in the export, so empty for now
 * @param specialty specialty name
 * @param specialtyShort specialty abbreviation
 * @param group group number
 * @param language teaching language
 * @param subgroups subgroup letters, one row each per day
 * @param entries the classes
 * @param days the grid layout
 * @param electives course projects of the group, in their own cells
 * @param notes notes under the grid
 * @param room the room of a room sheet, null on the sheet of a group
 */
public record Sheet(
    String key,
    String academicYear,
    String semester,
    int course,
    String courseRoman,
    String stream,
    String specialty,
    String specialtyShort,
    String group,
    String language,
    List<String> subgroups,
    List<SheetEntry> entries,
    List<SheetDay> days,
    List<String> electives,
    List<String> notes,
    @Nullable SheetRoom room) {

  /** Study form value of a full-time sheet. */
  public static final String FULL_TIME = "FULL_TIME";

  /** Study form value of a part-time sheet. */
  public static final String PART_TIME = "PART_TIME";

  public Sheet {
    subgroups = List.copyOf(subgroups);
    entries = List.copyOf(entries);
    days = List.copyOf(days);
    electives = List.copyOf(electives);
    notes = List.copyOf(notes);
  }

  /** The sheet of a group. */
  public Sheet(
      String key,
      String academicYear,
      String semester,
      int course,
      String courseRoman,
      String stream,
      String specialty,
      String specialtyShort,
      String group,
      String language,
      List<String> subgroups,
      List<SheetEntry> entries,
      List<SheetDay> days,
      List<String> electives,
      List<String> notes) {
    this(
        key,
        academicYear,
        semester,
        course,
        courseRoman,
        stream,
        specialty,
        specialtyShort,
        group,
        language,
        subgroups,
        entries,
        days,
        electives,
        notes,
        null);
  }

  /** The same sheet with other data of its classes, which keep their order and place. */
  Sheet withEntries(List<SheetEntry> changed) {
    return new Sheet(
        key,
        academicYear,
        semester,
        course,
        courseRoman,
        stream,
        specialty,
        specialtyShort,
        group,
        language,
        subgroups,
        changed,
        days,
        electives,
        notes,
        room);
  }

  /** Study form of the sheet: part-time sheets have dated rows or classes (R9). */
  public String studyForm() {
    boolean dated =
        days.stream().anyMatch(day -> day.date() != null)
            || entries.stream().anyMatch(entry -> entry.date() != null);
    return dated ? PART_TIME : FULL_TIME;
  }
}
