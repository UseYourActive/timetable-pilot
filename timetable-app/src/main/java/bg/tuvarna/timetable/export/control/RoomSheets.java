package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.export.entity.Sheet;
import bg.tuvarna.timetable.export.entity.SheetEntry;
import bg.tuvarna.timetable.export.entity.SheetRoom;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TimeGrid;
import bg.tuvarna.timetable.planning.entity.Timetable;
import bg.tuvarna.timetable.planning.entity.WeekParity;
import java.time.DayOfWeek;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * Builds one weekly sheet per room (ticket #185): every class held there once, with the groups that
 * attend it, and how full the room is. Part-time (dated, R9) classes are left out. A room without
 * classes has an empty sheet, so its free week can be seen.
 */
public final class RoomSheets {

  /** Every (day, hour, parity) of the week: 5 days, 13 hours, odd and even weeks. */
  private static final int HALF_SLOTS = TimeGrid.DAYS.size() * TimeGrid.HOURS_PER_DAY * 2;

  private RoomSheets() {}

  /** One sheet per room of the timetable, sorted by room id. */
  public static List<Sheet> build(Timetable timetable, List<SpecialtyInfo> specialties) {
    Map<String, List<Lesson>> byRoom = new HashMap<>();
    for (Lesson lesson : timetable.getLessons()) {
      if (lesson.isAssigned() && !lesson.isDated()) {
        byRoom.computeIfAbsent(lesson.assignedRoom().id(), id -> new ArrayList<>()).add(lesson);
      }
    }
    Map<String, String> codes = codes(timetable, specialties);
    return timetable.getRooms().stream()
        .sorted(Comparator.comparing(Room::id))
        .map(room -> sheet(room, byRoom.getOrDefault(room.id(), List.of()), timetable, codes))
        .toList();
  }

  /** The room sheets of this room and this type; a criterion that is null or blank is not set. */
  public static List<Sheet> filter(
      List<Sheet> sheets, @Nullable String roomId, @Nullable RoomType type) {
    return sheets.stream()
        .filter(sheet -> {
          SheetRoom room = sheet.room();
          return room != null
              && (roomId == null || roomId.isBlank() || roomId.equals(room.id()))
              && (type == null || type == room.type());
        })
        .toList();
  }

  private static Sheet sheet(
      Room room, List<Lesson> lessons, Timetable timetable, Map<String, String> codes) {
    List<SheetEntry> entries = new ArrayList<>();
    Map<String, String> abbreviations = new TreeMap<>();
    for (Lesson lesson : lessons) {
      LessonSpec spec = lesson.getSpec();
      String shortName = Names.abbreviation(spec.subject());
      if (!shortName.equals(spec.subject())) {
        abbreviations.put(shortName, spec.subject());
      }
      entries.add(
          SheetBuilder.entry(lesson, spec.weeks(), SheetEntry.ALL_SUBGROUPS, shortName)
              .withGroups(groups(spec, codes)));
    }
    entries.sort(SheetBuilder.ENTRY_ORDER.thenComparing(SheetEntry::lessonId));
    // An empty room has no class to take the year and semester from: any class of the timetable.
    List<Lesson> all = lessons.isEmpty() ? timetable.getLessons() : lessons;
    return new Sheet(
        "room|" + room.id(),
        all.isEmpty() ? "" : all.getFirst().getSpec().academicYear(),
        all.isEmpty() ? "" : all.getFirst().getSpec().semester(),
        0,
        "",
        "",
        "",
        "",
        "",
        "",
        List.of(),
        entries,
        SheetLayout.layout(entries, List.of()),
        List.of(),
        SheetBuilder.notes(entries, abbreviations, false),
        new SheetRoom(room.id(), room.type(), room.capacity(), occupancy(entries)));
  }

  /**
   * Percent of the half-slots taken, with one decimal. Classes at the same time in a shared sports
   * hall count once, so it never exceeds 100.
   */
  private static double occupancy(List<SheetEntry> entries) {
    record HalfSlot(DayOfWeek day, int hour, WeekParity parity) {}
    Set<HalfSlot> taken = new HashSet<>();
    for (SheetEntry entry : entries) {
      List<WeekParity> parities =
          entry.parity() == WeekParity.EVERY
              ? List.of(WeekParity.ODD, WeekParity.EVEN)
              : List.of(entry.parity());
      for (int hour = entry.startHour(); hour < entry.endHour(); hour++) {
        for (WeekParity parity : parities) {
          taken.add(new HalfSlot(entry.day(), hour, parity));
        }
      }
    }
    return Math.round(taken.size() * 1000.0 / HALF_SLOTS) / 10.0;
  }

  /** The groups that attend, such as "СИТ 2 к. гр. 3 а,б; КСТ 2 к. гр. 1 а". */
  private static String groups(LessonSpec spec, Map<String, String> codes) {
    Map<String, List<StudentGroup>> cohorts = new LinkedHashMap<>();
    for (StudentGroup group : spec.groups()) {
      // A joined class that starts after the term of a group is not theirs (R2, R3).
      if (!spec.weeksOf(group).isEmpty()) {
        cohorts.computeIfAbsent(group.cohortKey(), key -> new ArrayList<>()).add(group);
      }
    }
    return cohorts.values().stream()
        .map(members -> {
          StudentGroup first = members.getFirst();
          String subgroups =
              members.stream().map(StudentGroup::subgroup).collect(Collectors.joining(","));
          String language =
              "BULGARIAN".equals(first.language()) ? "" : " (" + first.language() + ")";
          return (codes.getOrDefault(first.specialty(), first.specialty())
                      + " "
                      + first.course()
                      + " к. гр. "
                      + first.group()
                      + " "
                      + subgroups)
                  .trim()
              + language;
        })
        .collect(Collectors.joining("; "));
  }

  /** The short code of each specialty; the full name when two specialties share a code. */
  private static Map<String, String> codes(Timetable timetable, List<SpecialtyInfo> specialties) {
    Map<String, String> official =
        specialties.stream()
            .collect(Collectors.toMap(SpecialtyInfo::name, SpecialtyInfo::code, (a, b) -> a));
    Map<String, List<String>> names =
        timetable.getLessons().stream()
            .flatMap(lesson -> lesson.getGroups().stream())
            .map(StudentGroup::specialty)
            .distinct()
            .collect(
                Collectors.groupingBy(
                    name -> official.getOrDefault(name, Names.abbreviation(name))));
    Map<String, String> codes = new HashMap<>();
    names.forEach((code, sharing) ->
        sharing.forEach(name -> codes.put(name, sharing.size() == 1 ? code : name)));
    return codes;
  }
}
