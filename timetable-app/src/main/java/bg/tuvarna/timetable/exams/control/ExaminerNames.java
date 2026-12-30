package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.planning.entity.Teacher;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Finds an examiner among the teachers of a weekly timetable. Exams name people with titles and
 * initials („гл.ас. д-р Ст. Колев“), a perfokarta with full names („СТЕФАН ПЕТРОВ КОЛЕВ“).
 */
final class ExaminerNames {

  private static final Pattern SPACES = Pattern.compile("\\s+");

  /** A dot with the next word right behind it, as in „гл.ас.“ and „Св.Димитрова“. */
  private static final Pattern TIGHT_DOT = Pattern.compile("\\.(?=\\p{L})");

  private record Candidate(Teacher teacher, List<String> words) {}

  private final List<Candidate> candidates;

  ExaminerNames(List<Teacher> teachers) {
    this.candidates =
        teachers.stream().map(teacher -> new Candidate(teacher, words(teacher.name()))).toList();
  }

  /**
   * The ids of the teachers the examiner may be: none when nobody fits, several when the name does
   * not say which one. Teachers with exactly the same name go before those that only fit it.
   */
  List<String> find(String examiner) {
    List<String> name = words(examiner);
    if (name.isEmpty()) {
      return List.of();
    }
    List<String> same =
        candidates.stream()
            .filter(candidate -> candidate.words().equals(name))
            .map(candidate -> candidate.teacher().id())
            .distinct()
            .toList();
    if (!same.isEmpty()) {
      return same;
    }
    return candidates.stream()
        .filter(candidate -> fits(name, candidate.words()))
        .map(candidate -> candidate.teacher().id())
        .distinct()
        .toList();
  }

  /** The words of a name in small letters, without the titles in front of it. */
  private static List<String> words(String name) {
    return Arrays.stream(SPACES.split(TIGHT_DOT.matcher(name).replaceAll(". ").strip()))
        .dropWhile(word -> word.isEmpty() || Character.isLowerCase(word.codePointAt(0)))
        .map(word -> word.toLowerCase(Locale.ROOT))
        .toList();
  }

  /** The same last name, and a first name (and middle name, when both have one) that fits. */
  private static boolean fits(List<String> one, List<String> other) {
    if (one.size() < 2 || other.size() < 2 || !one.getLast().equals(other.getLast())) {
      return false;
    }
    boolean middle = one.size() == 2 || other.size() == 2 || wordFits(one.get(1), other.get(1));
    return middle && wordFits(one.getFirst(), other.getFirst());
  }

  /** The same word, or an initial that is the beginning of the other word. */
  private static boolean wordFits(String one, String other) {
    return one.equals(other) || isInitialOf(one, other) || isInitialOf(other, one);
  }

  private static boolean isInitialOf(String initial, String word) {
    return initial.endsWith(".") && word.startsWith(initial.substring(0, initial.length() - 1));
  }
}
