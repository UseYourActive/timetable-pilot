package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.Predicate;

/**
 * A teacher.
 *
 * @param id teacher id from the perfokarta export
 * @param name full name
 * @param department department name (perfokarta {@code departmentName})
 * @param faculty faculty name (perfokarta {@code facultyName})
 * @param blocked weekly fixed commitments (R11), with the impossible hours staff entered
 * @param wishes unwanted and preferred hours staff entered (R16)
 * @param absences one-off commitments on calendar dates; they block part-time classes only (R11)
 */
public record Teacher(
    String id,
    String name,
    String department,
    String faculty,
    List<BlockedTime> blocked,
    List<AvailabilitySlot> wishes,
    List<DatedAbsence> absences) {

  public Teacher {
    blocked = List.copyOf(blocked);
    wishes = wishes.stream().filter(wish -> wish.kind() != Availability.UNAVAILABLE).toList();
    absences = List.copyOf(absences);
  }

  /** A teacher without entered wishes. */
  public Teacher(
      String id, String name, String department, String faculty, List<BlockedTime> blocked) {
    this(id, name, department, faculty, blocked, List.of(), List.of());
  }

  /**
   * The same teacher with the availability staff entered: impossible hours join the imported
   * commitments, unwanted and preferred hours become wishes. Entries made earlier replace each
   * other; the imported commitments stay.
   */
  public Teacher withAvailability(List<AvailabilitySlot> slots) {
    List<BlockedTime> all = new ArrayList<>(blocked);
    all.removeIf(BlockedTime::entered);
    slots.stream()
        .filter(slot -> slot.kind() == Availability.UNAVAILABLE)
        .map(AvailabilitySlot::asBlockedTime)
        .filter(block -> !all.contains(block))
        .forEach(all::add);
    return new Teacher(id, name, department, faculty, all, slots, absences);
  }

  /** The same teacher without these commitments. */
  public Teacher withoutBlocks(Predicate<BlockedTime> lifted) {
    return blocked.stream().noneMatch(lifted)
        ? this
        : new Teacher(
            id,
            name,
            department,
            faculty,
            blocked.stream().filter(lifted.negate()).toList(),
            wishes,
            absences);
  }

  /** The same teacher with those of the given absences that are theirs, instead of earlier ones. */
  public Teacher withAbsences(List<DatedAbsence> all) {
    List<DatedAbsence> own = all.stream().filter(a -> a.teacherId().equals(id)).toList();
    return own.equals(absences)
        ? this
        : new Teacher(id, name, department, faculty, blocked, wishes, own);
  }

  /** A teacher without a known faculty and without entered wishes. */
  public Teacher(String id, String name, String department, List<BlockedTime> blocked) {
    this(id, name, department, "", blocked, List.of(), List.of());
  }

  /** True when a class at that time would clash with a fixed commitment. */
  public boolean isBlocked(DayOfWeek day, int startHour, int length) {
    return blocked.stream().anyMatch(b -> b.overlaps(day, startHour, length));
  }

  /** True when a part-time class on that date and hours would overlap a dated absence. */
  public boolean isAbsent(LocalDate date, int startHour, int length) {
    return absences.stream().anyMatch(a -> a.overlaps(date, startHour, length));
  }

  /** The wishes a class at that time ignores; empty when it keeps all of them (R16). */
  public Optional<IgnoredWish> ignoredWish(DayOfWeek day, int startHour, int length) {
    if (wishes.isEmpty()) {
      return Optional.empty();
    }
    boolean hasPreferred = wishes.stream().anyMatch(w -> w.kind() == Availability.PREFERRED);
    List<Integer> unwanted = new ArrayList<>();
    List<Integer> notPreferred = new ArrayList<>();
    for (int hour = startHour;
        hour < startHour + length && hour <= TimeGrid.HOURS_PER_DAY;
        hour++) {
      if (is(day, hour, Availability.UNWANTED)) {
        unwanted.add(hour);
      } else if (hasPreferred && !is(day, hour, Availability.PREFERRED)) {
        notPreferred.add(hour);
      }
    }
    return unwanted.isEmpty() && notPreferred.isEmpty()
        ? Optional.empty()
        : Optional.of(new IgnoredWish(name, day, unwanted, notPreferred));
  }

  private boolean is(DayOfWeek day, int hour, Availability kind) {
    return wishes.stream().anyMatch(w -> w.day() == day && w.hour() == hour && w.kind() == kind);
  }

  @Override
  public String toString() {
    return name;
  }
}
