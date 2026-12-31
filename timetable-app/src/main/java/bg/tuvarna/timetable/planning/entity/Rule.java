package bg.tuvarna.timetable.planning.entity;

import java.util.Arrays;
import java.util.Optional;

/**
 * Every constraint the solver knows, with the spec rule it implements, a Bulgarian description and
 * its default level. The id is the Timefold constraint name and the configuration key.
 */
public enum Rule {
  TEACHING_WINDOW("teaching-window", "R1", "Занятие извън учебния ден (7:15–20:00)", Level.HARD),
  CLASS_START("class-start", "R1", "Занятието не започва в допустим час", Level.HARD),
  TERM_WEEKS(
      "term-weeks",
      "R3",
      "Занятие след края на семестъра (морски специалности и последен курс: до 10. седм.)",
      Level.HARD),
  LUNCH_BREAK("lunch-break", "R5", "Занятие в обедната почивка 12:45–13:30", Level.HARD),
  MAX_DAILY_HOURS("max-daily-hours", "R6", "Над 6 учебни часа на ден за група", Level.HARD),
  LECTURES_ONLY_DAY("lectures-only-day", "R7", "Ден само с лекции за група", Level.SOFT),
  SPORT_LAST("sport-last", "R8", "Спортът не е последното занятие за деня", Level.SOFT),
  PART_TIME_PERIOD("part-time-period", "R9", "Задочно занятие извън избрания период", Level.HARD),
  PART_TIME_HOLIDAY("part-time-holiday", "R9", "Задочно занятие в празничен ден", Level.HARD),
  PART_TIME_BLOCK(
      "part-time-block",
      "R9",
      "Задочното занятие не е в блок 8:15–11:00, 11:15–12:45, 14:15–17:00 или 17:15–19:00",
      Level.HARD),
  ROOM_CONFLICT("room-conflict", "R10", "Конфликт на зала", Level.HARD),
  TEACHER_CONFLICT("teacher-conflict", "R10", "Конфликт на преподавател", Level.HARD),
  STUDENT_GROUP_CONFLICT(
      "student-group-conflict", "R10", "Конфликт на студентска група", Level.HARD),
  TEACHER_UNAVAILABLE(
      "teacher-unavailable",
      "R11",
      "Преподавателят е зает (съвет, комисия, друга заетост, невъзможен час)",
      Level.HARD),
  ROOM_CAPACITY("room-capacity", "R12", "Недостатъчен капацитет на залата", Level.HARD),
  ROOM_TYPE("room-type", "R12", "Неподходящ тип зала", Level.HARD),
  ROOM_REQUEST("room-request", "R12", "Залата не е от посочените в перфокартата", Level.HARD),
  ROOM_MULTIMEDIA("room-multimedia", "R12", "Залата няма нужната мултимедия", Level.HARD),
  TEACHER_GAPS(
      "teacher-gaps", "R13", "Дупки в графика на преподавател (учебни часове)", Level.SOFT),
  STUDENT_GAPS("student-gaps", "R13", "Дупки в графика на група (учебни часове)", Level.SOFT),
  TEACHER_PREFERENCE(
      "teacher-preference",
      "R16",
      "Занятие в нежелан час или извън предпочитаните часове на преподавателя",
      Level.SOFT),
  SINGLE_CLASS_DAY("single-class-day", "R17", "Ден само с едно занятие за група", Level.SOFT),
  SHORT_NIGHT(
      "short-night",
      "R18",
      "Начало в 7:15 след ден, завършил в 19:00 или по-късно, за група",
      Level.SOFT),
  BUILDING_CHANGE(
      "building-change",
      "R19",
      "Смяна на сграда между две поредни занятия на група или преподавател",
      Level.SOFT),
  TEACHER_DAILY_HOURS(
      "teacher-daily-hours", "R20", "Над 8 учебни часа на ден за преподавател", Level.SOFT),
  KEEP_PLACEMENT(
      "keep-placement",
      "R15",
      "Занятието е преместено спрямо разписа, от който започва повторното планиране",
      Level.SOFT);

  /** How a constraint counts. */
  public enum Level {
    HARD,
    SOFT,
    OFF
  }

  private final String id;
  private final String specRule;
  private final String description;
  private final Level defaultLevel;

  Rule(String id, String specRule, String description, Level defaultLevel) {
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

  public static Optional<Rule> byId(String id) {
    return Arrays.stream(values()).filter(rule -> rule.id.equals(id)).findFirst();
  }
}
