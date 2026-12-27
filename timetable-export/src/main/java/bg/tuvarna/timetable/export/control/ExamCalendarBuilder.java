package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.api.model.ExamKind;
import bg.tuvarna.timetable.api.model.ScheduledExam;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import net.fortuna.ical4j.model.Calendar;
import net.fortuna.ical4j.model.component.VEvent;
import net.fortuna.ical4j.model.property.Description;
import net.fortuna.ical4j.model.property.DtEnd;
import net.fortuna.ical4j.model.property.DtStamp;
import net.fortuna.ical4j.model.property.DtStart;
import net.fortuna.ical4j.model.property.Location;
import net.fortuna.ical4j.model.property.Summary;
import net.fortuna.ical4j.model.property.Uid;

/**
 * Writes the exams of one group or examiner as an iCalendar file (RFC 5545, ticket #258), with the
 * same header and Europe/Sofia {@code VTIMEZONE} as the weekly calendars ({@link CalendarBuilder}).
 * Every placed exam is one event in local time; an exam without a date is left out. Its UID is the
 * session and the exam, so a new run of the same session updates the event instead of adding one.
 */
public final class ExamCalendarBuilder {

  private ExamCalendarBuilder() {}

  /**
   * One calendar.
   *
   * @param name shown as the calendar's name
   * @param sessionId the exam session the exams belong to, part of every UID
   * @param exams the exams, each once; unplaced ones are skipped
   * @param stamp the moment of publishing (DTSTAMP)
   */
  public static String build(
      String name, UUID sessionId, List<ScheduledExam> exams, Instant stamp) {
    Calendar ics = CalendarBuilder.header(name);
    List<ScheduledExam> placed = new ArrayList<>();
    for (ScheduledExam exam : exams) {
      if (isPlaced(exam)) {
        placed.add(exam);
      }
    }
    placed.sort(
        Comparator.comparing(ScheduledExam::getDate)
            .thenComparing(ScheduledExam::getStart)
            .thenComparing(ScheduledExam::getId));
    for (ScheduledExam exam : placed) {
      ics.add(event(sessionId, exam, stamp));
    }
    return ics.toString();
  }

  /** True when the solver gave the exam a date and a start time. */
  static boolean isPlaced(ScheduledExam exam) {
    return exam.getDate() != null && exam.getStart() != null;
  }

  private static VEvent event(UUID sessionId, ScheduledExam exam, Instant stamp) {
    LocalDateTime start = exam.getDate().atTime(LocalTime.parse(exam.getStart()));
    LocalDateTime end = start.plusHours(exam.getDurationHours());
    VEvent event = new VEvent();
    event.add(new Uid(uid(sessionId, exam)));
    event.replace(new DtStamp(stamp));
    event.add(CalendarBuilder.local(new DtStart<>(start)));
    event.add(CalendarBuilder.local(new DtEnd<>(end)));
    event.add(new Summary(summary(exam)));
    if (exam.getRoom() != null && !exam.getRoom().isBlank()) {
      event.add(new Location(exam.getRoom()));
    }
    event.add(new Description(description(exam)));
    return event;
  }

  /** {@code exam/<session>/<exam>@timetable.tu-varna.bg}. */
  static String uid(UUID sessionId, ScheduledExam exam) {
    return "exam/" + sessionId + "/" + exam.getId() + CalendarBuilder.UID_DOMAIN;
  }

  /** The discipline and the kind: {@code изпит} or {@code поправителен изпит}. */
  static String summary(ScheduledExam exam) {
    return exam.getDiscipline() + " (" + kindLabel(exam.getKind()) + ")";
  }

  static String kindLabel(ExamKind kind) {
    return kind == ExamKind.RESIT ? "поправителен изпит" : "изпит";
  }

  /** The examiners, then the groups, one per line. */
  static String description(ScheduledExam exam) {
    List<String> lines = new ArrayList<>();
    lines.addAll(exam.getExaminers());
    lines.addAll(exam.getGroups());
    return String.join("\n", lines);
  }
}
