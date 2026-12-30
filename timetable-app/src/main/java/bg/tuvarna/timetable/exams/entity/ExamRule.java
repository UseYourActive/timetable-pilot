package bg.tuvarna.timetable.exams.entity;

import bg.tuvarna.timetable.planning.entity.Rule.Level;
import java.util.Arrays;
import java.util.Optional;

/**
 * Every rule of the exam solver (docs/specs/exams/exam-planning.md), with its default level. The id
 * is the Timefold constraint name and the configuration key under {@code timetable.constraints}.
 */
public enum ExamRule {
  GROUP_SAME_DAY("exam-group-same-day", "E2", "Два изпита на група в един ден", Level.HARD),
  MIN_DAYS_BETWEEN(
      "exam-min-days-between", "E3", "Твърде малко дни между два изпита на група", Level.HARD),
  TEACHER_CONFLICT(
      "exam-teacher-conflict", "E4", "Преподавател на два изпита по едно време", Level.HARD),
  ROOM_CONFLICT("exam-room-conflict", "E5", "Два изпита в една зала по едно време", Level.HARD),
  ROOM_CAPACITY("exam-room-capacity", "E6", "Недостатъчно места в залата", Level.HARD),
  ROOM_TYPE("exam-room-type", "E7", "Неподходяща или непосочена зала", Level.HARD),
  TEACHER_UNAVAILABLE(
      "exam-teacher-unavailable", "E8", "Изпит, когато преподавателят не може", Level.HARD),
  SITTINGS_TOGETHER(
      "exam-sittings-together", "E9", "Части на един изпит не са по едно време", Level.HARD),
  RESIT_AFTER_REGULAR(
      "exam-resit-after-regular", "E16", "Поправителният изпит не е след редовния", Level.HARD),
  ROOM_WEEKLY_CLASS(
      "exam-room-weekly-class", "E17", "Изпит в зала, в която има занятие", Level.HARD),
  TEACHER_UNWANTED(
      "exam-teacher-unwanted", "E11", "Изпит в нежелан от преподавателя час", Level.SOFT),
  TEACHER_PREFERRED(
      "exam-teacher-preferred", "E12", "Изпит в предпочитан от преподавателя час", Level.SOFT),
  SPREAD("exam-spread", "E13", "Изпитите на група са твърде близо един до друг", Level.SOFT),
  TEACHER_DAILY_LOAD(
      "exam-teacher-daily-load", "E14", "Преподавател с повече от един изпит на ден", Level.SOFT),
  TEACHER_WEEKLY_CLASS(
      "exam-teacher-weekly-class", "E18", "Изпит, докато преподавателят води занятие", Level.SOFT),
  KEEP_PLACEMENT(
      "exam-keep-placement", "E19", "Изпит, преместен от предишното си място", Level.SOFT);

  private final String id;
  private final String specRule;
  private final String description;
  private final Level defaultLevel;

  ExamRule(String id, String specRule, String description, Level defaultLevel) {
    this.id = id;
    this.specRule = specRule;
    this.description = description;
    this.defaultLevel = defaultLevel;
  }

  public String id() {
    return id;
  }

  public String specRule() {
    return specRule;
  }

  public String description() {
    return description;
  }

  public Level defaultLevel() {
    return defaultLevel;
  }

  /** Whether a match is a wish that is met (E12) and not a violation. */
  public boolean isReward() {
    return this == TEACHER_PREFERRED;
  }

  public static Optional<ExamRule> byId(String id) {
    return Arrays.stream(values()).filter(rule -> rule.id.equals(id)).findFirst();
  }
}
