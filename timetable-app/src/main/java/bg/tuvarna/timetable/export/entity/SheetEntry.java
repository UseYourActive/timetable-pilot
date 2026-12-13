package bg.tuvarna.timetable.export.entity;

import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.WeekParity;
import java.time.DayOfWeek;

/**
 * One class on a sheet.
 *
 * @param lessonId the class
 * @param day day
 * @param startHour first academic hour
 * @param hours length in academic hours
 * @param subgroup the subgroup row, or {@link #ALL_SUBGROUPS} when the class spans every row
 * @param type kind of class
 * @param subject full discipline name
 * @param subjectShort abbreviation used in the cell
 * @param teacher short teacher name, such as "Р. Радков"
 * @param teacherId teacher id
 * @param room room
 * @param weeks week label, empty for the whole term
 * @param parity odd, even or every week
 */
public record SheetEntry(
    String lessonId,
    DayOfWeek day,
    int startHour,
    int hours,
    String subgroup,
    LessonType type,
    String subject,
    String subjectShort,
    String teacher,
    String teacherId,
    String room,
    String weeks,
    WeekParity parity) {

  /** Marks a class that every subgroup of the sheet attends. */
  public static final String ALL_SUBGROUPS = "*";

  public int endHour() {
    return startHour + hours;
  }

  public boolean spansAllSubgroups() {
    return ALL_SUBGROUPS.equals(subgroup);
  }
}
