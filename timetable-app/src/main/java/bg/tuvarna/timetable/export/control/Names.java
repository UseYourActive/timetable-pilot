package bg.tuvarna.timetable.export.control;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/** Short forms used on the official sheet. */
public final class Names {

  private static final Set<String> STOP_WORDS =
      Set.of(
          "и", "на", "за", "в", "във", "с", "със", "от", "по", "до", "the", "of", "and", "for",
          "in", "to");
  private static final String[] ROMAN = {"", "I", "II", "III", "IV", "V", "VI", "VII", "VIII"};

  private Names() {}

  /**
   * Initials of the significant words: "Компютърни мрежи и Интернет" → "КМИ". A one-word name is
   * kept whole.
   */
  public static String abbreviation(String name) {
    List<String> words = words(name);
    if (words.size() <= 1) {
      return name.trim();
    }
    String initials =
        words.stream()
            .filter(word -> !STOP_WORDS.contains(word.toLowerCase(Locale.ROOT)))
            .filter(word -> Character.isLetterOrDigit(word.charAt(0)))
            .map(word -> Character.isDigit(word.charAt(0)) ? word : word.substring(0, 1))
            .collect(Collectors.joining())
            .toUpperCase(Locale.ROOT);
    return initials.isEmpty() ? name.trim() : initials;
  }

  /** "РОСЕН СТЕФАНОВ РАДКОВ" → "Р. Радков". */
  public static String shortTeacher(String fullName) {
    List<String> words =
        Arrays.stream(fullName.trim().split("\\s+")).filter(w -> !w.isEmpty()).toList();
    if (words.isEmpty()) {
      return fullName;
    }
    if (words.size() == 1) {
      return capitalize(words.getFirst());
    }
    return capitalize(words.getFirst()).charAt(0) + ". " + capitalize(words.getLast());
  }

  /** 1 → I, 4 → IV. */
  public static String roman(int number) {
    return number > 0 && number < ROMAN.length ? ROMAN[number] : Integer.toString(number);
  }

  private static List<String> words(String text) {
    return Arrays.stream(text.trim().split("[\\s\\-–,()]+")).filter(w -> !w.isEmpty()).toList();
  }

  private static String capitalize(String word) {
    String lower = word.toLowerCase(Locale.ROOT);
    StringBuilder out = new StringBuilder(lower.length());
    boolean start = true;
    for (char c : lower.toCharArray()) {
      out.append(start ? Character.toUpperCase(c) : c);
      start = c == '-';
    }
    return out.toString();
  }
}
