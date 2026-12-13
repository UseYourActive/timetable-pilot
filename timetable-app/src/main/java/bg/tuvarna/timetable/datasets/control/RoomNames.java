package bg.tuvarna.timetable.datasets.control;

import bg.tuvarna.timetable.datasets.entity.RoomRequest;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.RoomType;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * Reads the free-text room field of a perfokarta row: "608Е/517Е", "307тв, 308тв", "229 NUK",
 * "201ТВ, 203,ТВ", "Зала на кат. СИТ". Spelling is normalized to the catalog form "608 Е".
 */
public final class RoomNames {

  private static final Map<Character, Character> LATIN_TO_CYRILLIC =
      Map.ofEntries(
          Map.entry('A', 'А'),
          Map.entry('B', 'В'),
          Map.entry('C', 'С'),
          Map.entry('E', 'Е'),
          Map.entry('H', 'Н'),
          Map.entry('K', 'К'),
          Map.entry('M', 'М'),
          Map.entry('O', 'О'),
          Map.entry('P', 'Р'),
          Map.entry('T', 'Т'),
          Map.entry('X', 'Х'),
          Map.entry('Y', 'У'));

  private static final Map<String, String> BUILDING_ALIASES = Map.of("NUK", "НУК", "НYК", "НУК");

  private static final Pattern DEPARTMENT =
      Pattern.compile("ЗАЛА\\s+НА\\s+(?:КАТ\\.?\\s*)?([А-Я]+)");
  private static final Pattern SEPARATORS = Pattern.compile("[,;/\\n]|\\.\\s");
  private static final Pattern NUMBER_BUILDING = Pattern.compile("^(\\d+)([А-ЯA-Z]+)$");
  private static final Pattern BUILDING_NUMBER = Pattern.compile("^([А-ЯA-Z]+)(\\d+)$");
  private static final Pattern NUMBER = Pattern.compile("^\\d+$");
  private static final Pattern BUILDING = Pattern.compile("^[А-ЯA-Z]+$");

  private final Map<String, Room> catalog;
  private final Set<String> buildings;

  /**
   * @param rooms the room catalog; ids are "number building", such as "608 Е"
   */
  public RoomNames(List<Room> rooms) {
    this.catalog = rooms.stream().collect(Collectors.toMap(Room::id, room -> room));
    this.buildings =
        rooms.stream()
            .map(Room::id)
            .filter(id -> id.contains(" "))
            .map(id -> id.substring(id.indexOf(' ') + 1))
            .collect(Collectors.toSet());
  }

  /** Upper case, Latin lookalikes turned into Cyrillic, whitespace collapsed. */
  public static String normalize(String text) {
    String upper = text.toUpperCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
    for (Map.Entry<String, String> alias : BUILDING_ALIASES.entrySet()) {
      upper = upper.replace(alias.getKey(), alias.getValue());
    }
    StringBuilder out = new StringBuilder(upper.length());
    for (char c : upper.toCharArray()) {
      out.append(LATIN_TO_CYRILLIC.getOrDefault(c, c));
    }
    return out.toString();
  }

  /** The department short name in "Зала на СИТ" / "зала на кат. СИТ", if the text is one. */
  public static @Nullable String department(String text) {
    Matcher matcher = DEPARTMENT.matcher(normalize(text));
    return matcher.find() ? matcher.group(1) : null;
  }

  /** Resolves the room text against the catalog. */
  public RoomRequest parse(@Nullable String text) {
    if (text == null || text.isBlank()) {
      return RoomRequest.none();
    }
    String department = department(text);
    if (department != null) {
      return departmentRooms(department, text);
    }
    List<String[]> tokens = tokens(normalize(text));
    Set<String> ids = new LinkedHashSet<>();
    List<String> unknown = new ArrayList<>();
    for (String[] token : tokens) {
      String id = token[0] + " " + building(token[1]);
      if (catalog.containsKey(id)) {
        ids.add(id);
      } else {
        unknown.add(id.trim());
      }
    }
    return new RoomRequest(ids, unknown);
  }

  private RoomRequest departmentRooms(String department, String text) {
    Set<String> ids =
        catalog.values().stream()
            .filter(room -> department.equals(room.department()))
            .filter(room -> room.type() == RoomType.COMPUTER_LAB)
            .map(Room::id)
            .collect(Collectors.toCollection(LinkedHashSet::new));
    return ids.isEmpty()
        ? new RoomRequest(Set.of(), List.of(text.trim()))
        : new RoomRequest(ids, List.of());
  }

  /** Splits into [number, building] pairs; a bare number takes the building of its neighbour. */
  private static List<String[]> tokens(String text) {
    List<String[]> pairs = new ArrayList<>();
    for (String part : SEPARATORS.split(text)) {
      String token = part.replace(" ", "").replace(".", "");
      if (token.isEmpty()) {
        continue;
      }
      Matcher nb = NUMBER_BUILDING.matcher(token);
      Matcher bn = BUILDING_NUMBER.matcher(token);
      if (nb.matches()) {
        pairs.add(new String[] {nb.group(1), nb.group(2)});
      } else if (bn.matches()) {
        pairs.add(new String[] {bn.group(2), bn.group(1)});
      } else if (NUMBER.matcher(token).matches()) {
        pairs.add(new String[] {token, ""});
      } else if (BUILDING.matcher(token).matches() && !pairs.isEmpty()) {
        String[] last = pairs.getLast();
        if (last[1].isEmpty()) {
          last[1] = token;
        }
      }
    }
    // Bare numbers ("307/308 ТВ"): take the building of the nearest later, then earlier, pair.
    for (int i = 0; i < pairs.size(); i++) {
      if (pairs.get(i)[1].isEmpty()) {
        pairs.get(i)[1] = neighbourBuilding(pairs, i);
      }
    }
    return pairs;
  }

  private static String neighbourBuilding(List<String[]> pairs, int index) {
    for (int i = index + 1; i < pairs.size(); i++) {
      if (!pairs.get(i)[1].isEmpty()) {
        return pairs.get(i)[1];
      }
    }
    for (int i = index - 1; i >= 0; i--) {
      if (!pairs.get(i)[1].isEmpty()) {
        return pairs.get(i)[1];
      }
    }
    return "";
  }

  /** Other spellings of a building: "114 МФ" in the perfokarta data is "114 М" on the sheets. */
  private static final Map<String, String> BUILDING_SYNONYMS = Map.of("МФ", "М");

  /** A known building code, repairing doubled letters such as "ТТВ". */
  private String building(String code) {
    if (code.isEmpty() || buildings.contains(code)) {
      return code;
    }
    String synonym = BUILDING_SYNONYMS.get(code);
    if (synonym != null && buildings.contains(synonym)) {
      return synonym;
    }
    String collapsed = code.replaceAll("(.)\\1+", "$1");
    return buildings.contains(collapsed) ? collapsed : code;
  }
}
