package bg.tuvarna.timetable.export.entity;

import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.WeekParity;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import org.jspecify.annotations.Nullable;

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
 * @param date the date of a part-time class (R9), null for a weekly one
 * @param weekNumbers the teaching weeks of the class, ascending (the calendar export turns them
 *     into dates)
 * @param pinned fixed by staff; a re-solve keeps the class where it is (F2)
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
    WeekParity parity,
    @Nullable LocalDate date,
    List<Integer> weekNumbers,
    boolean pinned) {

  public SheetEntry {
    weekNumbers = List.copyOf(weekNumbers);
  }

  /** A class that is not pinned. */
  public SheetEntry(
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
      WeekParity parity,
      @Nullable LocalDate date,
      List<Integer> weekNumbers) {
    this(
        lessonId,
        day,
        startHour,
        hours,
        subgroup,
        type,
        subject,
        subjectShort,
        teacher,
        teacherId,
        room,
        weeks,
        parity,
        date,
        weekNumbers,
        false);
  }

  /** A class without its week numbers. */
  public SheetEntry(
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
      WeekParity parity,
      @Nullable LocalDate date) {
    this(
        lessonId,
        day,
        startHour,
        hours,
        subgroup,
        type,
        subject,
        subjectShort,
        teacher,
        teacherId,
        room,
        weeks,
        parity,
        date,
        List.of());
  }

  /** A weekly class. */
  public SheetEntry(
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
    this(
        lessonId,
        day,
        startHour,
        hours,
        subgroup,
        type,
        subject,
        subjectShort,
        teacher,
        teacherId,
        room,
        weeks,
        parity,
        null);
  }

  /** Marks a class that every subgroup of the sheet attends. */
  public static final String ALL_SUBGROUPS = "*";

  public int endHour() {
    return startHour + hours;
  }

  public boolean spansAllSubgroups() {
    return ALL_SUBGROUPS.equals(subgroup);
  }
}
