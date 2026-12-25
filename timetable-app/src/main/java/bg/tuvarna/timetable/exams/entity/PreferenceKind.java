package bg.tuvarna.timetable.exams.entity;

/** What a teacher says about a time for exams (F9). */
public enum PreferenceKind {
  /** The teacher would like to examine then (rule E12). */
  PREFERRED,
  /** The teacher would rather not examine then (rule E11). */
  UNWANTED,
  /** The teacher cannot examine then (rule E8, hard). */
  UNAVAILABLE
}
