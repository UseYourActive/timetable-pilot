package bg.tuvarna.timetable.planning.control;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.datasets.control.RoomNames;
import bg.tuvarna.timetable.datasets.entity.RoomRequest;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.DayOfWeek;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * The official timetable of the planning office (#89): the {@code _official} placement that {@code
 * tools/umo/build_export.py} writes into every row of {@code data/umo/zimen-export.json}, put onto
 * the classes of an import so that our rules can score it without solving.
 *
 * <p>A class is matched by its id {@code <perfokartaId>/r<rowIndex>}: {@link
 * bg.tuvarna.timetable.datasets.control.LessonAssembler} names a class after the first row of its
 * draft, so a union stream or a merged lecture takes the placement of its first row and the {@code
 * _official} of its other rows is ignored. The row index counts every row of the perfokarta, also
 * those the assembler skips (projects, unknown activities).
 *
 * <p>A class whose room text does not resolve to exactly one catalog room keeps its official
 * timeslot and has no room ({@code noRoom}): the time rules ({@code SharedStreams.PLACED} needs
 * only the timeslot) still count it, the room rules leave it out. Sport classes have no {@code
 * _official} and stay unplaced ({@code noOfficial}). An official length other than the length of
 * the class is only counted ({@code lengthDiffers}); the class keeps its own length.
 */
public final class OfficialTimetable {

  /**
   * One official placement.
   *
   * @param day the day, or null when the export names no weekday
   * @param startHour the academic hour of {@link TimeGrid} the class starts at
   * @param hours the official length in academic hours
   * @param room the printed room text, such as "НУК320"; empty when none
   */
  record Official(@Nullable DayOfWeek day, int startHour, int hours, String room) {}

  /**
   * How the classes of the problem were placed.
   *
   * @param placed classes with the official timeslot and room
   * @param noOfficial classes without an official placement (sport, no entry)
   * @param badSlot classes whose official day or start hour is not on the grid; left unplaced
   * @param noRoom classes with the official timeslot but no room (room text empty or not exactly
   *     one catalog room)
   * @param lengthDiffers classes whose official length differs from their own (information only)
   */
  record Counts(int placed, int noOfficial, int badSlot, int noRoom, int lengthDiffers) {

    int total() {
      return placed + noOfficial + badSlot + noRoom;
    }
  }

  /** The problem with the official placements set, and how many classes got one. */
  record Result(Timetable timetable, Counts counts) {}

  private OfficialTimetable() {}

  /** The official timetable of {@code data/umo/zimen-export.json}. */
  public static Timetable load() {
    try {
      JsonNode raw =
          Fixtures.mapper().readTree(Fixtures.locateFile(OfficialScoreRun.DEFAULT_EXPORT).toFile());
      List<Room> rooms = Fixtures.rooms();
      Timetable problem =
          SampleSolveRun.problem(
              new LessonAssembler(Fixtures.settings(), rooms)
                  .assemble(Fixtures.mapper().treeToValue(raw, PerfokartaExport.class)),
              DailyHoursLimits.DEFAULT);
      return build(problem, read(raw), rooms).timetable();
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /**
   * The official placements of an export, keyed by lesson id; empty when no row has one.
   *
   * @param export the raw export JSON ({@code teachers[].years[].perfokartas[].rows[]})
   */
  static Map<String, Official> read(JsonNode export) {
    Map<String, Official> placements = new LinkedHashMap<>();
    for (JsonNode teacher : export.path("teachers")) {
      for (JsonNode year : teacher.path("years")) {
        for (JsonNode perfokarta : year.path("perfokartas")) {
          String id = perfokarta.path("id").asText();
          JsonNode rows = perfokarta.path("rows");
          for (int i = 0; i < rows.size(); i++) {
            JsonNode official = rows.get(i).path("_official");
            if (official.isObject()) {
              placements.put(id + "/r" + i, official(official));
            }
          }
        }
      }
    }
    return placements;
  }

  private static Official official(JsonNode node) {
    return new Official(
        day(node.path("day").asText("")),
        node.path("startHour").asInt(0),
        node.path("hours").asInt(0),
        node.path("room").asText("").trim());
  }

  private static @Nullable DayOfWeek day(String text) {
    try {
      return DayOfWeek.valueOf(text.trim());
    } catch (IllegalArgumentException e) {
      return null;
    }
  }

  /**
   * A copy of the unsolved {@code problem} with the official placements on its classes, and how
   * many classes got one; {@code problem} itself stays unsolved.
   *
   * @param problem an unsolved problem, as {@link ProblemBuilder#build} returns it
   * @param official the placements of {@link #read}
   * @param rooms the room catalog
   */
  static Result build(Timetable problem, Map<String, Official> official, List<Room> rooms) {
    RoomNames names = new RoomNames(rooms);
    Map<String, Room> byId =
        rooms.stream().collect(Collectors.toMap(Room::id, Function.identity(), (a, b) -> a));
    int placed = 0;
    int noOfficial = 0;
    int badSlot = 0;
    int noRoom = 0;
    int lengthDiffers = 0;
    List<Lesson> lessons = new ArrayList<>();
    Set<Timeslot> timeslots = new LinkedHashSet<>(problem.getTimeslots());
    for (Lesson lesson : problem.getLessons()) {
      Official entry = official.get(lesson.getId());
      if (entry == null) {
        noOfficial++;
        lessons.add(lesson);
        continue;
      }
      if (entry.hours() != lesson.getHours()) {
        lengthDiffers++;
      }
      DayOfWeek day = entry.day();
      if (day == null
          || !TimeGrid.DAYS.contains(day)
          || entry.startHour() < 1
          || entry.startHour() > TimeGrid.HOURS_PER_DAY) {
        badSlot++;
        lessons.add(lesson);
        continue;
      }
      Timeslot slot = new Timeslot(day, entry.startHour());
      Room room = room(names, byId, entry.room());
      timeslots.add(slot);
      lessons.add(placed(lesson, slot, room));
      if (room == null) {
        noRoom++;
      } else {
        placed++;
      }
    }
    Timetable timetable =
        new Timetable(
            List.copyOf(timeslots),
            problem.getRooms(),
            problem.getStudentGroups(),
            problem.getTeachers(),
            lessons,
            problem.getConstraintWeightOverrides());
    timetable.setDailyHoursLimits(problem.dailyHours());
    timetable.setTeacherHoursLimit(problem.teacherHours());
    timetable.setPartTimePeriods(problem.getPartTimePeriods());
    return new Result(timetable, new Counts(placed, noOfficial, badSlot, noRoom, lengthDiffers));
  }

  /**
   * A copy of the class at the official timeslot and room. The official choice may lie outside the
   * values the solver would offer (a start hour off the grid, a room of another type), so both are
   * added to the value ranges of the copy; the rules then report them instead of Timefold refusing
   * the solution.
   */
  private static Lesson placed(Lesson lesson, Timeslot slot, @Nullable Room room) {
    List<Room> candidateRooms = new ArrayList<>(lesson.getCandidateRooms());
    if (room != null && !candidateRooms.contains(room)) {
      candidateRooms.add(room);
    }
    List<Timeslot> candidateTimeslots = new ArrayList<>(lesson.getCandidateTimeslots());
    if (!candidateTimeslots.contains(slot)) {
      candidateTimeslots.add(slot);
    }
    Lesson copy = new Lesson(lesson.getSpec(), candidateRooms, candidateTimeslots);
    copy.setTermStart(lesson.getTermStart());
    copy.setTimeslot(slot);
    copy.setRoom(room);
    return copy;
  }

  private static @Nullable Room room(RoomNames names, Map<String, Room> byId, String text) {
    RoomRequest request = names.parse(text);
    if (request.roomIds().size() != 1 || !request.unknown().isEmpty()) {
      return null;
    }
    return byId.get(request.roomIds().iterator().next());
  }
}
