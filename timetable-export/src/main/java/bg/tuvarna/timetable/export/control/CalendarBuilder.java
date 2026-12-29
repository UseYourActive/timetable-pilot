package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.api.model.AcademicHour;
import bg.tuvarna.timetable.api.model.SheetEntry;
import bg.tuvarna.timetable.api.model.TimeGrid;
import bg.tuvarna.timetable.export.entity.TeachingCalendar;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import net.fortuna.ical4j.model.Calendar;
import net.fortuna.ical4j.model.TimeZoneRegistryFactory;
import net.fortuna.ical4j.model.component.VEvent;
import net.fortuna.ical4j.model.component.VTimeZone;
import net.fortuna.ical4j.model.parameter.TzId;
import net.fortuna.ical4j.model.property.Description;
import net.fortuna.ical4j.model.property.DtEnd;
import net.fortuna.ical4j.model.property.DtStamp;
import net.fortuna.ical4j.model.property.DtStart;
import net.fortuna.ical4j.model.property.Location;
import net.fortuna.ical4j.model.property.ProdId;
import net.fortuna.ical4j.model.property.Summary;
import net.fortuna.ical4j.model.property.Uid;
import net.fortuna.ical4j.model.property.XProperty;
import net.fortuna.ical4j.model.property.immutable.ImmutableStatus;

/**
 * Writes the classes of one group or teacher as an iCalendar file (RFC 5545, ticket #40), with
 * ical4j. Every date of a class is one event in local Europe/Sofia time with the zone's rules in a
 * VTIMEZONE, so a class keeps its hour across the daylight saving change. Its UID is the class and
 * its teaching week (or date), so publishing again updates the event instead of adding a copy.
 * A date on which the class is not held stays in the file as a cancelled event (F2), so a
 * subscribed calendar shows it.
 */
public final class CalendarBuilder {

  /** The time zone of the university. */
  public static final String ZONE = "Europe/Sofia";

  static final String PRODUCT_ID = "-//TU Varna//Timetable//BG";

  /** Starts the title of a cancelled event, because some calendar programs ignore the status. */
  static final String CANCELLED_PREFIX = "ОТПАДА: ";

  static final String UID_DOMAIN = "@timetable.tu-varna.bg";

  /** The zone with its daylight saving rules, from the tz database that ical4j ships. */
  private static final VTimeZone SOFIA =
      java.util.Objects.requireNonNull(
              TimeZoneRegistryFactory.getInstance().createRegistry().getTimeZone(ZONE), ZONE)
          .getVTimeZone();

  private CalendarBuilder() {}

  /**
   * One calendar.
   *
   * @param name shown as the calendar's name
   * @param entries the classes, each once
   * @param grid the academic hours
   * @param calendar the teaching weeks and the holidays
   * @param stamp the moment of publishing (DTSTAMP)
   */
  public static String build(
      String name,
      List<SheetEntry> entries,
      TimeGrid grid,
      TeachingCalendar calendar,
      Instant stamp) {
    Calendar ics = header(name);
    Map<Integer, AcademicHour> hours = byIndex(grid.getHours());
    Map<Integer, AcademicHour> partTimeHours =
        grid.getPartTimeHours() == null || grid.getPartTimeHours().isEmpty()
            ? hours
            : byIndex(grid.getPartTimeHours());
    List<SheetEntry> sorted = new ArrayList<>(entries);
    sorted.sort(Comparator.comparing(SheetEntry::getLessonId));
    for (SheetEntry entry : sorted) {
      for (Occurrence occurrence : occurrences(entry, calendar)) {
        Map<Integer, AcademicHour> grid0 = entry.getDate() == null ? hours : partTimeHours;
        ics.add(event(entry, occurrence, grid0, stamp));
      }
    }
    return ics.toString();
  }

  /**
   * An empty calendar with the header every file of this service shares: product id, version,
   * {@code PUBLISH}, its name and the Europe/Sofia {@code VTIMEZONE}. The exam calendars use it
   * too.
   */
  static Calendar header(String name) {
    Calendar ics = new Calendar();
    ics.add(new ProdId(PRODUCT_ID));
    ics.add(net.fortuna.ical4j.model.property.immutable.ImmutableVersion.VERSION_2_0);
    ics.add(net.fortuna.ical4j.model.property.immutable.ImmutableCalScale.GREGORIAN);
    ics.add(net.fortuna.ical4j.model.property.immutable.ImmutableMethod.PUBLISH);
    ics.add(new XProperty("X-WR-CALNAME", name));
    ics.add(new XProperty("X-WR-TIMEZONE", ZONE));
    ics.add(SOFIA);
    return ics;
  }

  /** A local date and time property in Europe/Sofia ({@code TZID}). */
  static <T extends net.fortuna.ical4j.model.property.DateProperty<LocalDateTime>> T local(
      T property) {
    property.add(new TzId(ZONE));
    return property;
  }

  /** One date of a class and the part of its UID that names the date. */
  record Occurrence(LocalDate date, String key) {}

  static List<Occurrence> occurrences(SheetEntry entry, TeachingCalendar calendar) {
    if (entry.getDate() != null) {
      return calendar.holidays().contains(entry.getDate())
          ? List.of()
          : List.of(new Occurrence(entry.getDate(), entry.getDate().toString()));
    }
    DayOfWeek day = DayOfWeek.valueOf(entry.getDay());
    List<Occurrence> result = new ArrayList<>();
    for (Integer week : weeks(entry)) {
      LocalDate date = calendar.dateOf(week, day);
      if (calendar.isTeachingDay(date)) {
        result.add(new Occurrence(date, "w" + week));
      }
    }
    return result;
  }

  /** Term length when a sheet entry carries no week numbers (sheets written before #40). */
  static final int TERM_WEEKS = 15;

  /** The week numbers of the entry; without them, the term's weeks of its parity. */
  static List<Integer> weeks(SheetEntry entry) {
    if (entry.getWeekNumbers() != null && !entry.getWeekNumbers().isEmpty()) {
      return entry.getWeekNumbers();
    }
    String parity = entry.getParity() == null ? "EVERY" : entry.getParity().name();
    List<Integer> weeks = new ArrayList<>();
    for (int week = 1; week <= TERM_WEEKS; week++) {
      boolean odd = week % 2 == 1;
      if ("EVERY".equals(parity) || ("ODD".equals(parity) == odd)) {
        weeks.add(week);
      }
    }
    return weeks;
  }

  private static VEvent event(
      SheetEntry entry, Occurrence occurrence, Map<Integer, AcademicHour> hours, Instant stamp) {
    LocalTime start = LocalTime.parse(hour(hours, entry.getStartHour()).getStart());
    LocalTime end =
        LocalTime.parse(hour(hours, entry.getStartHour() + entry.getHours() - 1).getEnd());
    VEvent event = new VEvent();
    event.add(new Uid(uid(entry, occurrence)));
    event.replace(new DtStamp(stamp));
    event.add(local(new DtStart<>(occurrence.date().atTime(start))));
    event.add(local(new DtEnd<>(occurrence.date().atTime(end))));
    boolean cancelled = isCancelled(entry, occurrence.date());
    String title = entry.getSubject() + " (" + entry.getTypeLabel() + ")";
    event.add(new Summary(cancelled ? CANCELLED_PREFIX + title : title));
    if (cancelled) {
      event.add(ImmutableStatus.VEVENT_CANCELLED);
    }
    event.add(new Location(entry.getRoom()));
    event.add(new Description(description(entry)));
    return event;
  }

  private static boolean isCancelled(SheetEntry entry, LocalDate date) {
    List<LocalDate> cancelled = entry.getCancelledDates();
    return cancelled != null && cancelled.contains(date);
  }

  static String uid(SheetEntry entry, Occurrence occurrence) {
    String subgroup = "*".equals(entry.getSubgroup()) ? "" : "/" + entry.getSubgroup();
    return entry.getLessonId() + subgroup + "/" + occurrence.key() + UID_DOMAIN;
  }

  private static String description(SheetEntry entry) {
    List<String> lines = new ArrayList<>();
    lines.add(entry.getTeacher());
    if (!"*".equals(entry.getSubgroup())) {
      lines.add("подгрупа " + entry.getSubgroup());
    }
    if (entry.getWeeks() != null && !entry.getWeeks().isEmpty()) {
      lines.add(entry.getWeeks());
    }
    return String.join("\n", lines);
  }

  private static AcademicHour hour(Map<Integer, AcademicHour> hours, int index) {
    AcademicHour hour = hours.get(index);
    if (hour == null) {
      throw new IllegalArgumentException("No academic hour " + index + " in the time grid");
    }
    return hour;
  }

  private static Map<Integer, AcademicHour> byIndex(List<AcademicHour> hours) {
    return hours.stream().collect(Collectors.toMap(AcademicHour::getIndex, Function.identity()));
  }
}
