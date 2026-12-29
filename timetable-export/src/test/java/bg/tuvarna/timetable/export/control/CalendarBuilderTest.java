package bg.tuvarna.timetable.export.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import bg.tuvarna.timetable.api.model.AcademicHour;
import bg.tuvarna.timetable.api.model.ChangePlace;
import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.api.model.TimeGrid;
import bg.tuvarna.timetable.export.entity.TeachingCalendar;
import biweekly.Biweekly;
import biweekly.ICalendar;
import biweekly.component.VEvent;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.IntStream;
import org.assertj.core.groups.Tuple;
import org.junit.jupiter.api.Test;

/**
 * The iCalendar files (ticket #40), read back with biweekly: a parser other than ical4j, which
 * wrote them.
 */
class CalendarBuilderTest {

  /** Monday 14 September 2026; week 7 starts on Monday 26 October, after the clocks go back. */
  static final LocalDate TERM_START = LocalDate.of(2026, 9, 14);

  static final ZoneId SOFIA = ZoneId.of("Europe/Sofia");
  static final Instant STAMP = Instant.parse("2026-09-01T10:00:00Z");
  static final TeachingCalendar NO_HOLIDAYS = new TeachingCalendar(TERM_START, Set.of());

  /** Start and end of {@link #partTimeBeforeLunch()}. */
  static final Tuple PART_TIME_BEFORE_LUNCH =
      tuple(LocalDateTime.of(2026, 9, 1, 11, 15), LocalDateTime.of(2026, 9, 1, 13, 0));

  @Test
  void every_odd_and_even_week_and_a_range_fall_on_the_right_dates() {
    List<LocalDate> every = dates(entry("every", "MONDAY", 2, weeks(1, 15, 1)), NO_HOLIDAYS);
    List<LocalDate> odd = dates(entry("odd", "MONDAY", 2, weeks(1, 15, 2)), NO_HOLIDAYS);
    List<LocalDate> even = dates(entry("even", "MONDAY", 2, weeks(2, 14, 2)), NO_HOLIDAYS);
    List<LocalDate> range = dates(entry("range", "MONDAY", 2, weeks(1, 10, 1)), NO_HOLIDAYS);

    assertThat(every).hasSize(15).startsWith(TERM_START).endsWith(LocalDate.of(2026, 12, 21));
    assertThat(odd)
        .hasSize(8)
        .startsWith(TERM_START, LocalDate.of(2026, 9, 28))
        .endsWith(LocalDate.of(2026, 12, 21));
    assertThat(even)
        .hasSize(7)
        .startsWith(LocalDate.of(2026, 9, 21), LocalDate.of(2026, 10, 5))
        .endsWith(LocalDate.of(2026, 12, 14));
    assertThat(range).hasSize(10).endsWith(LocalDate.of(2026, 11, 16));
    assertThat(every).allMatch(date -> date.getDayOfWeek() == java.time.DayOfWeek.MONDAY);
  }

  @Test
  void a_class_keeps_its_hour_before_and_after_the_last_sunday_of_october() {
    ICalendar ics = parse(build(List.of(entry("dst", "MONDAY", 2, List.of(6, 7)))));

    List<VEvent> events = ics.getEvents();
    assertThat(events).hasSize(2);
    LocalDateTime before = local(events.get(0));
    LocalDateTime after = local(events.get(1));
    assertThat(before).isEqualTo(LocalDateTime.of(2026, 10, 19, 8, 15));
    assertThat(after).isEqualTo(LocalDateTime.of(2026, 10, 26, 8, 15));
    // The same local hour is a different UTC hour: summer time (+3) before, winter time (+2) after.
    assertThat(utcHour(events.get(0))).isEqualTo(5);
    assertThat(utcHour(events.get(1))).isEqualTo(6);
    // Two academic hours: 08:15 to 10:00.
    assertThat(events.get(1).getDateEnd().getValue().toInstant().atZone(SOFIA).toLocalTime())
        .isEqualTo(LocalTime.of(10, 0));
  }

  @Test
  void the_file_carries_the_europe_sofia_zone_with_its_rules() {
    String text = build(List.of(entry("tz", "MONDAY", 2, List.of(1))));

    assertThat(text)
        .contains("BEGIN:VTIMEZONE", "TZID:Europe/Sofia", "BEGIN:DAYLIGHT", "BEGIN:STANDARD")
        .contains("DTSTART;TZID=Europe/Sofia:20260914T081500");
  }

  @Test
  void holidays_have_no_classes() {
    TeachingCalendar calendar =
        new TeachingCalendar(
            TERM_START, Set.of(LocalDate.of(2026, 9, 22), LocalDate.of(2026, 12, 28)));
    // Tuesday 22 September (Independence Day) is week 2; Monday 28 December (moved Christmas) week
    // 16.
    List<LocalDate> tuesdays = dates(entry("tue", "TUESDAY", 2, weeks(1, 3, 1)), calendar);
    List<LocalDate> mondays = dates(entry("mon", "MONDAY", 2, List.of(15, 16, 17)), calendar);

    assertThat(tuesdays).containsExactly(LocalDate.of(2026, 9, 15), LocalDate.of(2026, 9, 29));
    assertThat(mondays).containsExactly(LocalDate.of(2026, 12, 21), LocalDate.of(2027, 1, 4));
  }

  @Test
  void the_non_teaching_dates_of_the_settings_are_the_only_holidays() {
    Settings settings =
        new Settings()
            .termStartDate(TERM_START)
            .nonTeachingDates(List.of(LocalDate.of(2026, 9, 29)));
    TeachingCalendar calendar = CalendarExporter.calendar(settings);
    List<LocalDate> tuesdays = dates(entry("tue", "TUESDAY", 2, weeks(1, 3, 1)), calendar);

    // 29 September is in the stored list; 22 September is not, so its class is there.
    assertThat(tuesdays).containsExactly(LocalDate.of(2026, 9, 15), LocalDate.of(2026, 9, 22));
    assertThat(CalendarExporter.calendar(new Settings().termStartDate(TERM_START)).holidays())
        .isEmpty();
  }

  @Test
  void a_part_time_class_on_its_date_and_none_on_a_holiday() {
    TimeGrid grid = grid();
    grid.setPartTimeHours(
        List.of(hour(8, "14:15", "15:00"), hour(9, "15:15", "16:00"), hour(10, "16:15", "17:00")));
    SheetEntry dated = entry("pt", "TUESDAY", 8, List.of()).hours(3).date(LocalDate.of(2026, 9, 1));
    SheetEntry free = entry("pt2", "MONDAY", 8, List.of()).hours(3).date(LocalDate.of(2026, 9, 7));
    TeachingCalendar calendar = new TeachingCalendar(TERM_START, Set.of(LocalDate.of(2026, 9, 7)));

    ICalendar ics =
        parse(CalendarBuilder.build("Задочно", List.of(dated, free), grid, calendar, STAMP));

    assertThat(ics.getEvents()).hasSize(1);
    assertThat(local(ics.getEvents().get(0))).isEqualTo(LocalDateTime.of(2026, 9, 1, 14, 15));
    assertThat(ics.getEvents().get(0).getUid().getValue())
        .isEqualTo("pt/2026-09-01@timetable.tu-varna.bg");
  }

  @Test
  void a_part_time_class_at_hours_5_and_6_ends_at_13_00_on_its_date() {
    List<VEvent> events = officialEvents(List.of(partTimeBeforeLunch()));

    assertThat(events)
        .extracting(CalendarBuilderTest::local, CalendarBuilderTest::localEnd)
        .containsExactly(PART_TIME_BEFORE_LUNCH);
  }

  @Test
  void a_weekly_class_at_hours_5_and_6_ends_at_12_45_in_every_week() {
    List<VEvent> events = officialEvents(List.of(weeklyBeforeLunch()));

    assertThat(events)
        .extracting(CalendarBuilderTest::local, CalendarBuilderTest::localEnd)
        .containsExactlyElementsOf(weeklyTimesBeforeLunch());
  }

  @Test
  void weekly_and_part_time_classes_in_one_calendar_keep_their_own_hours() {
    List<VEvent> events = officialEvents(List.of(weeklyBeforeLunch(), partTimeBeforeLunch()));

    assertThat(events)
        .filteredOn(event -> event.getUid().getValue().startsWith("part-time/"))
        .extracting(CalendarBuilderTest::local, CalendarBuilderTest::localEnd)
        .containsExactly(PART_TIME_BEFORE_LUNCH);
    assertThat(events)
        .filteredOn(event -> event.getUid().getValue().startsWith("weekly/"))
        .extracting(CalendarBuilderTest::local, CalendarBuilderTest::localEnd)
        .containsExactlyElementsOf(weeklyTimesBeforeLunch());
    assertThat(events).hasSize(16);
  }

  @Test
  void publishing_again_changes_the_event_with_the_same_id() {
    ICalendar first = parse(build(List.of(entry("lesson-1", "MONDAY", 2, List.of(3)))));
    ICalendar again = parse(build(List.of(entry("lesson-1", "WEDNESDAY", 5, List.of(3)))));

    VEvent before = first.getEvents().get(0);
    VEvent after = again.getEvents().get(0);
    assertThat(after.getUid().getValue())
        .isEqualTo(before.getUid().getValue())
        .isEqualTo("lesson-1/w3@timetable.tu-varna.bg");
    assertThat(local(before)).isEqualTo(LocalDateTime.of(2026, 9, 28, 8, 15));
    assertThat(local(after)).isEqualTo(LocalDateTime.of(2026, 9, 30, 11, 15));
  }

  @Test
  void a_date_without_the_class_is_a_cancelled_event_with_the_same_id_and_time() {
    List<VEvent> before = parse(build(List.of(weeklyBeforeLunch()))).getEvents();
    LocalDate date = LocalDate.of(2026, 9, 28);

    List<VEvent> after =
        parse(build(List.of(weeklyBeforeLunch().cancelledDates(List.of(date))))).getEvents();

    assertThat(after)
        .extracting(
            event -> event.getUid().getValue(),
            CalendarBuilderTest::local,
            CalendarBuilderTest::localEnd,
            event -> event.getLocation().getValue())
        .containsExactlyElementsOf(
            before.stream()
                .map(event ->
                    tuple(
                        event.getUid().getValue(),
                        local(event),
                        localEnd(event),
                        event.getLocation().getValue()))
                .toList());
    assertThat(after)
        .filteredOn(event -> event.getStatus() != null)
        .singleElement()
        .satisfies(event -> {
          assertThat(event.getUid().getValue()).isEqualTo("weekly/w3@timetable.tu-varna.bg");
          assertThat(event.getStatus().isCancelled()).isTrue();
          assertThat(event.getSummary().getValue()).isEqualTo("ОТПАДА: Програмиране (л.у.)");
        });
    assertThat(after)
        .filteredOn(event -> event.getStatus() == null)
        .hasSize(14)
        .allSatisfy(
            event -> assertThat(event.getSummary().getValue()).isEqualTo("Програмиране (л.у.)"));
    assertThat(before).allSatisfy(event -> assertThat(event.getStatus()).isNull());
  }

  @Test
  void subgroups_get_their_own_ids_and_the_event_names_the_class() {
    SheetEntry a = entry("lab", "MONDAY", 2, List.of(1)).subgroup("а").weeks("седм. 1");
    SheetEntry b = entry("lab", "MONDAY", 2, List.of(1)).subgroup("б");

    ICalendar ics = parse(build(List.of(a, b)));

    assertThat(ics.getEvents())
        .extracting(event -> event.getUid().getValue())
        .containsExactly("lab/а/w1@timetable.tu-varna.bg", "lab/б/w1@timetable.tu-varna.bg");
    VEvent event = ics.getEvents().get(0);
    assertThat(event.getSummary().getValue()).isEqualTo("Програмиране (л.у.)");
    assertThat(event.getLocation().getValue()).isEqualTo("114 М");
    assertThat(event.getDescription().getValue()).isEqualTo("Р. Радков\nподгрупа а\nседм. 1");
    assertThat(ics.getExperimentalProperty("X-WR-CALNAME").getValue()).isEqualTo("Група 1");
  }

  @Test
  void an_hour_outside_the_grid_is_refused() {
    List<SheetEntry> entries = List.of(entry("late", "MONDAY", 14, List.of(1)));
    assertThatThrownBy(() -> build(entries)).isInstanceOf(IllegalArgumentException.class);
  }

  /** A part-time class on Tuesday 1 September 2026, hours 5 and 6. */
  static SheetEntry partTimeBeforeLunch() {
    return entry("part-time", "TUESDAY", 5, List.of()).date(LocalDate.of(2026, 9, 1));
  }

  /** A weekly class on Mondays of weeks 1 to 15, hours 5 and 6. */
  static SheetEntry weeklyBeforeLunch() {
    return entry("weekly", "MONDAY", 5, weeks(1, 15, 1));
  }

  /** Start and end of {@link #weeklyBeforeLunch()} in each of its 15 weeks. */
  static List<Tuple> weeklyTimesBeforeLunch() {
    return IntStream.range(0, 15)
        .mapToObj(TERM_START::plusWeeks)
        .map(date -> tuple(date.atTime(11, 15), date.atTime(12, 45)))
        .toList();
  }

  static List<VEvent> officialEvents(List<SheetEntry> entries) {
    return parse(CalendarBuilder.build("x", entries, officialGrid(), NO_HOLIDAYS, STAMP))
        .getEvents();
  }

  static String build(List<SheetEntry> entries) {
    return CalendarBuilder.build("Група 1", entries, grid(), NO_HOLIDAYS, STAMP);
  }

  static List<LocalDate> dates(SheetEntry entry, TeachingCalendar calendar) {
    ICalendar ics = parse(CalendarBuilder.build("x", List.of(entry), grid(), calendar, STAMP));
    return ics.getEvents().stream().map(event -> local(event).toLocalDate()).toList();
  }

  /** Parses with biweekly and fails on any warning, so the file is valid RFC 5545. */
  static ICalendar parse(String text) {
    List<List<biweekly.io.ParseWarning>> warnings = new ArrayList<>();
    ICalendar ics = Biweekly.parse(text).warnings(warnings).first();
    assertThat(ics).isNotNull();
    assertThat(warnings).allSatisfy(list -> assertThat(list).isEmpty());
    assertThat(ics.validate(biweekly.ICalVersion.V2_0).isEmpty())
        .as(ics.validate(biweekly.ICalVersion.V2_0).toString())
        .isTrue();
    return ics;
  }

  static LocalDateTime local(VEvent event) {
    return event.getDateStart().getValue().toInstant().atZone(SOFIA).toLocalDateTime();
  }

  static LocalDateTime localEnd(VEvent event) {
    return event.getDateEnd().getValue().toInstant().atZone(SOFIA).toLocalDateTime();
  }

  static int utcHour(VEvent event) {
    return event.getDateStart().getValue().toInstant().atOffset(ZoneOffset.UTC).getHour();
  }

  static List<Integer> weeks(int from, int to, int step) {
    return IntStream.iterate(from, week -> week <= to, week -> week + step).boxed().toList();
  }

  static SheetEntry entry(String lessonId, String day, int startHour, List<Integer> weeks) {
    return new SheetEntry()
        .lessonId(lessonId)
        .day(day)
        .startHour(startHour)
        .hours(2)
        .subgroup("*")
        .typeLabel("л.у.")
        .subject("Програмиране")
        .teacher("Р. Радков")
        .teacherId("t1")
        .room("114 М")
        .weeks("")
        .weekNumbers(weeks);
  }

  static TimeGrid grid() {
    List<AcademicHour> hours = new ArrayList<>();
    for (int index = 1; index <= 13; index++) {
      LocalTime start = LocalTime.of(6 + index, 15);
      hours.add(hour(index, start.toString(), start.plusMinutes(45).toString()));
    }
    return new TimeGrid().hours(hours);
  }

  /**
   * Both grids with the times of {@code TimeGrid} in timetable-app: they differ in hour 6 (weekly
   * 12:00 to 12:45, part-time 12:15 to 13:00) and hour 7.
   */
  static TimeGrid officialGrid() {
    List<AcademicHour> weekly = grid().getHours();
    weekly.set(5, hour(6, "12:00", "12:45"));
    weekly.set(6, hour(7, "13:30", "14:15"));
    List<AcademicHour> partTime = grid().getHours();
    partTime.set(5, hour(6, "12:15", "13:00"));
    partTime.set(6, hour(7, "13:15", "14:00"));
    return new TimeGrid().hours(weekly).partTimeHours(partTime);
  }

  static AcademicHour hour(int index, String start, String end) {
    return new AcademicHour().index(index).start(start).end(end).period(1);
  }

  @Test
  void the_earlier_place_of_a_moved_class_changes_nothing_in_the_file() {
    List<Integer> weeks = weeks(1, 15, 1);
    ChangePlace earlier = new ChangePlace().day("FRIDAY").startHour(5).room("208 М");

    assertThat(build(List.of(entry("moved", "MONDAY", 2, weeks).earlier(earlier))))
        .isEqualTo(build(List.of(entry("moved", "MONDAY", 2, weeks))));
  }
}
