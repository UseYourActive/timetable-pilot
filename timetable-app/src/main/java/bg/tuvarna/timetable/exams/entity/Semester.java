package bg.tuvarna.timetable.exams.entity;

import java.util.Arrays;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/** The semester an exam session follows, named as in the perfokarta. */
public enum Semester {
  ZIMEN("ЗИМЕН"),
  LETEN("ЛЕТЕН");

  private final String label;

  Semester(String label) {
    this.label = label;
  }

  /** The label a weekly class carries. */
  public String label() {
    return label;
  }

  /** The semester with exactly that name; empty when it is missing or unknown. */
  public static Optional<Semester> byName(@Nullable String name) {
    return Arrays.stream(values()).filter(semester -> semester.name().equals(name)).findFirst();
  }
}
