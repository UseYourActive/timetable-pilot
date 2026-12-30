package bg.tuvarna.timetable.export.entity;

import bg.tuvarna.timetable.planning.entity.LessonChange.Placement;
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
 * @param groups the attending groups, such as "СИТ 2 к. гр. 3 а,б", on a room sheet; null on the
 *     sheet of a group
 * @param cancelledDates the dates on which a weekly class is not held (F2), ascending
 * @param earlier where a moved class was in the timetable that this published one replaced (#894);
 *     null for every other class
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
    boolean pinned,
    @Nullable String groups,
    List<LocalDate> cancelledDates,
    @Nullable Placement earlier) {

  public SheetEntry {
    weekNumbers = List.copyOf(weekNumbers);
    cancelledDates = List.copyOf(cancelledDates);
  }

  /** A class on the sheet of a group. */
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
      List<Integer> weekNumbers,
      boolean pinned) {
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
        pinned,
        null,
        List.of(),
        null);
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

  /** The same class with the label of the groups that attend it, for a room sheet. */
  public SheetEntry withGroups(String label) {
    return with(label, cancelledDates, earlier);
  }

  /** The same class with the dates on which it is not held. */
  public SheetEntry withCancelledDates(List<LocalDate> dates) {
    return with(groups, dates, earlier);
  }

  /** The same class with the place it had in the timetable published before. */
  public SheetEntry withEarlier(Placement place) {
    return with(groups, cancelledDates, place);
  }

  private SheetEntry with(
      @Nullable String label, List<LocalDate> dates, @Nullable Placement place) {
    return new SheetEntry(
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
        pinned,
        label,
        dates,
        place);
  }

  public int endHour() {
    return startHour + hours;
  }

  public boolean spansAllSubgroups() {
    return ALL_SUBGROUPS.equals(subgroup);
  }
}
