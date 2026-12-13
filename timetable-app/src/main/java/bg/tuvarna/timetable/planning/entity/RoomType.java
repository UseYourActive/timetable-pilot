package bg.tuvarna.timetable.planning.entity;

/** Kind of room a class needs (R12). */
public enum RoomType {
  LECTURE_HALL,
  SEMINAR_ROOM,
  COMPUTER_LAB,
  SPORTS_HALL;

  /** The room type a class of the given kind needs when the perfokarta names no room. */
  public static RoomType defaultFor(LessonType type) {
    return switch (type) {
      case LECTURE -> LECTURE_HALL;
      case SEMINAR -> SEMINAR_ROOM;
      case LAB -> COMPUTER_LAB;
      case SPORT -> SPORTS_HALL;
    };
  }
}
