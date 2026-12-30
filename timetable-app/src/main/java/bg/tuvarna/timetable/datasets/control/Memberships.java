package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.api.model.PkMembership;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Turns additional memberships (councils, committees, other work) into weekly blocked time. */
public final class Memberships {

  /** Assumed length when only a start time is given. */
  static final int DEFAULT_MINUTES = 90;

  private static final Pattern INTERVAL =
      Pattern.compile("(\\d{1,2})[:.](\\d{2})\\s*-\\s*(\\d{1,2})[:.](\\d{2})");

  /** White space of any kind, also the no-break space. */
  private static final Pattern SPACE = Pattern.compile("[\\s\\p{Z}]+");

  private Memberships() {}

  /**
   * The weekly block of a membership. Empty when it has no weekday (it is tied to dates only), when
   * it lists specific dates (a one-off, not a weekly commitment), or when the time is unreadable.
   */
  public static Optional<BlockedTime> weeklyBlock(PkMembership membership) {
    String dayText = membership.getDayOfTheWeek();
    if (dayText == null || dayText.isBlank()) {
      return Optional.empty();
    }
    if (membership.getDates() != null && !membership.getDates().isEmpty()) {
      return Optional.empty();
    }
    DayOfWeek day;
    try {
      day = DayOfWeek.valueOf(dayText.trim().toUpperCase(Locale.ROOT));
    } catch (IllegalArgumentException e) {
      return Optional.empty();
    }
    String reason = membership.getSyvet() == null ? "" : membership.getSyvet();
    return interval(membership).map(times -> new BlockedTime(day, times[0], times[1], reason));
  }

  /** The note of a membership with single spaces, for staff only; empty when it has none. */
  static Optional<String> note(PkMembership membership) {
    return Optional.ofNullable(membership.getZabelejka())
        .map(note -> SPACE.matcher(note).replaceAll(" ").strip())
        .filter(note -> !note.isEmpty());
  }

  /**
   * The one-off absences of a membership tied to calendar dates: one per date, for the membership's
   * hours (the whole day when it has none). Unreadable dates are skipped.
   */
  public static List<DatedAbsence> datedAbsences(String teacherId, PkMembership membership) {
    if (membership.getDates() == null || membership.getDates().isEmpty()) {
      return List.of();
    }
    LocalTime[] times = interval(membership).orElse(new LocalTime[] {LocalTime.MIN, LocalTime.MAX});
    String reason = membership.getSyvet() == null ? "" : membership.getSyvet();
    List<DatedAbsence> out = new ArrayList<>();
    for (String date : membership.getDates()) {
      try {
        out.add(
            new DatedAbsence(teacherId, LocalDate.parse(date.trim()), times[0], times[1], reason));
      } catch (DateTimeParseException | NullPointerException e) {
        // not a date: skip
      }
    }
    return out;
  }

  private static Optional<LocalTime[]> interval(PkMembership membership) {
    String duration = membership.getDuration();
    if (duration != null) {
      Matcher matcher = INTERVAL.matcher(duration);
      if (matcher.find()) {
        LocalTime from = time(matcher.group(1), matcher.group(2));
        LocalTime to = time(matcher.group(3), matcher.group(4));
        return from.isBefore(to) ? Optional.of(new LocalTime[] {from, to}) : Optional.empty();
      }
    }
    String start = membership.getStartTime();
    if (start == null) {
      return Optional.empty();
    }
    try {
      LocalTime from =
          LocalTime.parse(start.trim().replace('.', ':')).truncatedTo(ChronoUnit.MINUTES);
      return Optional.of(new LocalTime[] {from, from.plusMinutes(DEFAULT_MINUTES)});
    } catch (DateTimeParseException e) {
      return Optional.empty();
    }
  }

  private static LocalTime time(String hours, String minutes) {
    return LocalTime.of(Integer.parseInt(hours) % 24, Integer.parseInt(minutes) % 60);
  }
}
