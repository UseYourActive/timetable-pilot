package bg.tuvarna.timetable.planning.entity;

/** Kind of class, with the abbreviation used on the official sheet. */
public enum LessonType {
  LECTURE("л."),
  SEMINAR("с.у."),
  LAB("л.у."),
  SPORT("спорт");

  private final String label;

  LessonType(String label) {
    this.label = label;
  }

  public String label() {
    return label;
  }
}
