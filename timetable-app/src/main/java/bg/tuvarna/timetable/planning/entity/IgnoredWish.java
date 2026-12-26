package bg.tuvarna.timetable.planning.entity;

import java.time.DayOfWeek;
import java.util.List;
import java.util.stream.Collectors;

/**
 * The wishes of a teacher that a placed class ignores (R16), named in the explanation.
 *
 * @param teacher teacher name
 * @param day day of the class
 * @param unwanted hours of the class the teacher marked as unwanted
 * @param notPreferred hours of the class outside the teacher's preferred hours
 */
public record IgnoredWish(
    String teacher, DayOfWeek day, List<Integer> unwanted, List<Integer> notPreferred) {

  public IgnoredWish {
    unwanted = List.copyOf(unwanted);
    notPreferred = List.copyOf(notPreferred);
  }

  /** Penalty: every hour that breaks a wish. */
  public int hours() {
    return unwanted.size() + notPreferred.size();
  }

  @Override
  public String toString() {
    StringBuilder text = new StringBuilder("Желание на ").append(teacher).append(":");
    if (!unwanted.isEmpty()) {
      text.append(" нежелан ").append(hours(unwanted));
    }
    if (!notPreferred.isEmpty()) {
      text.append(unwanted.isEmpty() ? "" : ";").append(" извън предпочитаните ");
      text.append(hours(notPreferred));
    }
    return text.toString();
  }

  private String hours(List<Integer> hours) {
    return TimeGrid.dayLabel(day)
        + " "
        + hours.stream()
            .map(h -> h + ". час (" + TimeGrid.hour(h).start() + ")")
            .collect(Collectors.joining(", "));
  }
}
