package bg.tuvarna.timetable.planning.entity;

import java.time.LocalDate;
import java.time.LocalTime;

/**
 * A teacher's one-off commitment on a calendar date. The weekly timetable is not changed for it:
 * the classes it overlaps need a substitute teacher that day.
 *
 * @param teacherId teacher id
 * @param date the date
 * @param from start time
 * @param to end time (exclusive)
 * @param reason what the commitment is
 */
public record DatedAbsence(
    String teacherId, LocalDate date, LocalTime from, LocalTime to, String reason) {}
