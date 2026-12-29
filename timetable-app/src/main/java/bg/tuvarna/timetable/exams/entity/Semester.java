package bg.tuvarna.timetable.exams.entity;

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

  /**
   * The semester with that name.
   *
   * @throws IllegalArgumentException when the name is missing or unknown, with the reason for staff
   */
  public static Semester parse(@Nullable String name) {
    if (name == null || name.isBlank()) {
      throw new IllegalArgumentException("Липсва semester: изберете ZIMEN или LETEN.");
    }
    for (Semester semester : values()) {
      if (semester.name().equals(name)) {
        return semester;
      }
    }
    throw new IllegalArgumentException(
        "Непознат semester „" + name + "“: изберете ZIMEN или LETEN.");
  }
}
