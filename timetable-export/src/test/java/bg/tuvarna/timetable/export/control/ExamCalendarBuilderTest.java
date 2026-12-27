package bg.tuvarna.timetable.export.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.api.model.ExamKind;
import bg.tuvarna.timetable.api.model.ScheduledExam;
import biweekly.Biweekly;
import biweekly.ICalendar;
import biweekly.component.VEvent;
import java.io.StringReader;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import net.fortuna.ical4j.data.CalendarBuilder;
import net.fortuna.ical4j.model.Calendar;
import org.junit.jupiter.api.Test;

/**
 * The exam calendars (ticket #258), read back with biweekly (a parser other than the writer) and
 * with ical4j.
 */
class ExamCalendarBuilderTest {

  static final UUID SESSION = UUID.fromString("11111111-2222-3333-4444-555555555555");
  static final Instant STAMP = Instant.parse("2027-01-01T10:00:00Z");
  static final ZoneId SOFIA = ZoneId.of("Europe/Sofia");

  @Test
  void a_winter_exam_starts_at_its_local_hour_and_lasts_its_hours() {
    String ics = build(exam("e1", LocalDate.of(2027, 1, 20), "09:00", 3));

    assertThat(ics)
        .contains("DTSTART;TZID=Europe/Sofia:20270120T090000")
        .contains("DTEND;TZID=Europe/Sofia:20270120T120000")
        .contains("BEGIN:VTIMEZONE")
        .contains("TZID:Europe/Sofia")
        .contains("PRODID:-//TU Varna//Timetable//BG")
        .contains("X-WR-CALNAME:СИТ 2к. 1а, изпити");
    VEvent event = single(ics);
    assertThat(event.getDateStart().getValue().toInstant())
        .isEqualTo(LocalDateTime.of(2027, 1, 20, 9, 0).atZone(SOFIA).toInstant())
        .isEqualTo(LocalDateTime.of(2027, 1, 20, 7, 0).toInstant(ZoneOffset.UTC));
    assertThat(event.getDateEnd().getValue().toInstant())
        .isEqualTo(LocalDateTime.of(2027, 1, 20, 10, 0).toInstant(ZoneOffset.UTC));
  }

  @Test
  void a_summer_exam_keeps_its_local_hours() {
    String ics = build(exam("e2", LocalDate.of(2027, 6, 28), "13:30", 2));

    assertThat(ics)
        .contains("DTSTART;TZID=Europe/Sofia:20270628T133000")
        .contains("DTEND;TZID=Europe/Sofia:20270628T153000");
    VEvent event = single(ics);
    // UTC+3 in summer, UTC+2 in winter
    assertThat(event.getDateStart().getValue().toInstant())
        .isEqualTo(LocalDateTime.of(2027, 6, 28, 10, 30).toInstant(ZoneOffset.UTC));
  }

  @Test
  void the_uid_names_the_session_and_the_exam() {
    VEvent event = single(build(exam("ex-42", LocalDate.of(2027, 1, 20), "09:00", 3)));

    assertThat(event.getUid().getValue())
        .isEqualTo("exam/11111111-2222-3333-4444-555555555555/ex-42@timetable.tu-varna.bg");
  }

  @Test
  void summary_location_and_description() {
    ScheduledExam regular = exam("e1", LocalDate.of(2027, 1, 20), "09:00", 3);
    ScheduledExam resit =
        exam("e2", LocalDate.of(2027, 1, 21), "09:00", 3).kind(ExamKind.RESIT);

    List<VEvent> events = parse(build(regular, resit)).getEvents();

    assertThat(events).hasSize(2);
    assertThat(events.get(0).getSummary().getValue()).isEqualTo("Програмни среди <C#> (изпит)");
    assertThat(events.get(1).getSummary().getValue())
        .isEqualTo("Програмни среди <C#> (поправителен изпит)");
    assertThat(events.get(0).getLocation().getValue()).isEqualTo("Е-401");
    assertThat(events.get(0).getDescription().getValue())
        .isEqualTo("доц. д-р Иван Иванов\nгл. ас. Мария Петрова\nСИТ 2к. 1а\nСИТ 2к. 1б");
  }

  @Test
  void unplaced_exams_are_left_out() {
    ScheduledExam unplaced =
        new ScheduledExam()
            .id("none")
            .discipline("Математика")
            .kind(ExamKind.REGULAR)
            .examiners(List.of("доц. Х"))
            .groups(List.of("СИТ 2к. 1а"))
            .students(20)
            .durationHours(3);

    String ics = build(unplaced, exam("e1", LocalDate.of(2027, 1, 20), "09:00", 3));

    assertThat(parse(ics).getEvents()).hasSize(1);
    assertThat(ics).doesNotContain("Математика");
    assertThat(parse(build(unplaced)).getEvents()).isEmpty();
  }

  @Test
  void the_output_parses_with_ical4j_and_validates_with_biweekly() throws Exception {
    String ics =
        build(
            exam("e1", LocalDate.of(2027, 1, 20), "09:00", 3),
            exam("e2", LocalDate.of(2027, 6, 28), "13:30", 2));

    Calendar parsed = new CalendarBuilder().build(new StringReader(ics));
    assertThat(parsed.getComponents("VEVENT")).hasSize(2);
    parsed.validate();
    ICalendar back = parse(ics);
    assertThat(back.validate(biweekly.ICalVersion.V2_0).isEmpty())
        .as(back.validate(biweekly.ICalVersion.V2_0).toString())
        .isTrue();
  }

  static ScheduledExam exam(String id, LocalDate date, String start, int hours) {
    return new ScheduledExam()
        .id(id)
        .discipline("Програмни среди <C#>")
        .kind(ExamKind.REGULAR)
        .examiners(List.of("доц. д-р Иван Иванов", "гл. ас. Мария Петрова"))
        .groups(List.of("СИТ 2к. 1а", "СИТ 2к. 1б"))
        .students(40)
        .durationHours(hours)
        .date(date)
        .start(start)
        .room("Е-401");
  }

  private static String build(ScheduledExam... exams) {
    return ExamCalendarBuilder.build("СИТ 2к. 1а, изпити", SESSION, List.of(exams), STAMP);
  }

  private static ICalendar parse(String ics) {
    return Biweekly.parse(ics).first();
  }

  private static VEvent single(String ics) {
    List<VEvent> events = parse(ics).getEvents();
    assertThat(events).hasSize(1);
    return events.get(0);
  }
}
