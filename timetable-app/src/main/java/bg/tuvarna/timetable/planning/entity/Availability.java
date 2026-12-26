package bg.tuvarna.timetable.planning.entity;

/** What staff entered for one hour of a teacher's week (F6). */
public enum Availability {
  /** The teacher cannot teach: a hard rule, together with the imported commitments (R11). */
  UNAVAILABLE,
  /** The teacher would rather not teach: a soft rule (R16). */
  UNWANTED,
  /** The teacher would like to teach: hours outside them count against the soft rule (R16). */
  PREFERRED
}
