package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.Perfokarta;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.api.model.PkCodeText;
import bg.tuvarna.timetable.api.model.PkIdName;
import bg.tuvarna.timetable.api.model.PkKurs;
import bg.tuvarna.timetable.api.model.PkRow;
import bg.tuvarna.timetable.api.model.PkTeacher;
import bg.tuvarna.timetable.api.model.PkTextName;
import bg.tuvarna.timetable.api.model.PkYear;
import bg.tuvarna.timetable.api.model.SportClassInput;
import bg.tuvarna.timetable.datasets.control.LessonAssembler;
import bg.tuvarna.timetable.planning.entity.LessonMatches;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

/** Recognising the classes of an older import in a newer one by their content (F2). */
class LessonMatcherTest {

  private static final String LECTURE = "LECII";
  private static final String LAB = "LAB_UPRAJNENIQ";

  private final LessonAssembler assembler =
      new LessonAssembler(Fixtures.settings(), Fixtures.rooms());

  @Test
  void after_a_removed_inserted_or_moved_row_only_classes_with_equal_content_are_pairs() {
    PkRow algorithms = row(LAB, "Алгоритми", "1а");
    PkRow databases = row(LAB, "Бази от данни", "1а");
    PkRow networks = row(LAB, "Мрежи", "1б");
    PkRow systems = row(LAB, "Операционни системи", "2а");
    List<LessonSpec> older = card(algorithms, databases, networks);

    List<LessonSpec> removed = card(databases, networks);
    LessonMatches match = LessonMatcher.match(older, removed);
    assertEqualContent(older, removed, match);
    assertCounts(match, 2, 0, 1);
    // The id of the removed class now belongs to another one.
    assertThat(removed.getFirst().id()).isEqualTo(older.getFirst().id());
    assertThat(match.newerId(older.getFirst().id())).isNull();
    assertThat(match.newerId(older.get(1).id())).isEqualTo(removed.getFirst().id());

    List<LessonSpec> inserted = card(systems, algorithms, databases, networks);
    match = LessonMatcher.match(older, inserted);
    assertEqualContent(older, inserted, match);
    assertCounts(match, 3, 1, 0);
    assertThat(match.olderId(inserted.getFirst().id())).isNull();

    List<LessonSpec> reordered = card(networks, algorithms, databases);
    match = LessonMatcher.match(older, reordered);
    assertEqualContent(older, reordered, match);
    assertCounts(match, 3, 0, 0);
  }

  @Test
  void removing_any_row_of_the_sample_never_pairs_classes_with_other_content() {
    PerfokartaExport export = Fixtures.sampleExport();
    List<LessonSpec> older = assembler.assemble(export).lessons();
    int cases = 0;
    for (Perfokarta card : cards(export)) {
      List<PkRow> rows = card.getRows();
      for (int i = 0; i < rows.size(); i++) {
        List<PkRow> fewer = new ArrayList<>(rows);
        fewer.remove(i);
        card.setRows(fewer);
        List<LessonSpec> newer = assembler.assemble(export).lessons();
        LessonMatches match = LessonMatcher.match(older, newer);
        assertEqualContent(older, newer, match);
        // One row belongs to one class, so at most that class is not found again.
        assertThat(match.removed()).as("row %d of %s", i, card.getId()).isLessThanOrEqualTo(1);
        cases++;
      }
      card.setRows(rows);
    }
    assertThat(cases).isEqualTo(646);
  }

  @Test
  void two_imports_of_the_sample_recognise_all_classes() {
    List<LessonSpec> older = assembler.assemble(Fixtures.sampleExport()).lessons();
    List<LessonSpec> newer = assembler.assemble(Fixtures.sampleExport()).lessons();

    LessonMatches match = LessonMatcher.match(older, newer);

    assertCounts(match, 251, 0, 0);
    assertThat(match.newerByOlder()).allSatisfy((o, n) -> assertThat(n).isEqualTo(o));
  }

  @Test
  void a_joined_class_without_its_first_row_is_recognised_while_its_groups_stay() {
    PkRow first = row(LECTURE, "Алгоритми", "1а").unionNumber(1);
    PkRow other = row(LAB, "Мрежи", "2а");
    PkRow sameGroup = row(LECTURE, "Алгоритми", "1а").unionNumber(1);
    PkRow secondGroup = row(LECTURE, "Алгоритми", "1б").unionNumber(1);
    List<LessonSpec> older = card(first, other, sameGroup, secondGroup);

    List<LessonSpec> newer = card(other, sameGroup, secondGroup);
    LessonMatches match = LessonMatcher.match(older, newer);

    LessonSpec before = only(older, "Алгоритми");
    LessonSpec after = only(newer, "Алгоритми");
    assertThat(after.id()).isNotEqualTo(before.id());
    assertThat(match.newerId(before.id())).isEqualTo(after.id());
    assertCounts(match, 2, 0, 0);
  }

  @Test
  void a_lecture_that_loses_a_subgroup_is_one_removed_and_one_new_class() {
    PkRow first = row(LECTURE, "Алгоритми", "1а");
    PkRow second = row(LECTURE, "Алгоритми", "1б");
    List<LessonSpec> older = card(first, second);
    List<LessonSpec> newer = card(second);
    assertThat(newer.getFirst().id()).isEqualTo(older.getFirst().id());

    assertCounts(LessonMatcher.match(older, newer), 0, 1, 1);
  }

  @Test
  void any_other_teacher_discipline_kind_or_weeks_is_another_class() {
    List<LessonSpec> older = card(row(LAB, "Алгоритми", "1а"));

    for (PkRow changed :
        List.of(
            row(LAB, "Мрежи", "1а"),
            row("SEM_UPRAJNENIQ", "Алгоритми", "1а"),
            row(LAB, "Алгоритми", "1б"),
            row(LAB, "Алгоритми", "1а").weeks("1-7"))) {
      assertCounts(LessonMatcher.match(older, card(changed)), 0, 1, 1);
    }
    PkRow same = row(LAB, "Алгоритми", "1а");
    assertCounts(LessonMatcher.match(older, card("t2", "ИВАН ИВАНОВ", same)), 0, 1, 1);
    // A corrected name or room wish is no other class: the id of the teacher decides.
    PkRow otherRoom = row(LAB, "Алгоритми", "1а").room("408 ТВ");
    assertCounts(LessonMatcher.match(older, card("t1", "ИВАН И. ИВАНОВ", otherRoom)), 1, 0, 0);
  }

  @Test
  void teachers_without_an_id_are_told_apart_by_name() {
    PkRow lab = row(LAB, "Алгоритми", "1а");
    List<LessonSpec> older = card("", "ИВАН ИВАНОВ", lab);

    assertCounts(LessonMatcher.match(older, card("", "ИВАН ИВАНОВ", lab)), 1, 0, 0);
    assertCounts(LessonMatcher.match(older, card("", "ПЕТЪР ПЕТРОВ", lab)), 0, 1, 1);
  }

  @Test
  void twins_are_paired_in_the_order_of_the_import() {
    PkRow twin = row(LAB, "Алгоритми", "1а");
    List<LessonSpec> three = card(twin, twin, twin);
    List<LessonSpec> two = card(row(LAB, "Мрежи", "1а"), twin, twin);

    LessonMatches match = LessonMatcher.match(three, two);

    assertCounts(match, 2, 1, 1);
    assertThat(match.newerByOlder())
        .isEqualTo(Map.of(three.get(0).id(), two.get(1).id(), three.get(1).id(), two.get(2).id()));
    assertThat(LessonMatcher.match(three, two)).isEqualTo(match);
  }

  @Test
  void a_sport_class_is_recognised_when_one_before_it_is_removed() {
    SportClassInput first = sport("1", "ПЪРВИ ТРЕНЬОР");
    SportClassInput second = sport("2", "ВТОРИ ТРЕНЬОР");
    List<LessonSpec> older = sports(first, second);
    List<LessonSpec> newer = sports(second);
    assertThat(newer.getFirst().id()).isEqualTo(older.getFirst().id());

    LessonMatches match = LessonMatcher.match(older, newer);

    assertCounts(match, 1, 0, 1);
    assertThat(match.newerId(older.get(1).id())).isEqualTo(newer.getFirst().id());
    SportClassInput otherTrainer = sport("2", "ТРЕТИ ТРЕНЬОР");
    assertCounts(LessonMatcher.match(newer, sports(otherTrainer)), 0, 1, 1);
  }

  private static void assertCounts(LessonMatches match, int recognised, int added, int removed) {
    assertThat(List.of(match.recognised(), match.added(), match.removed()))
        .as("recognised, added, removed")
        .containsExactly(recognised, added, removed);
  }

  /** Every pair has the same teacher, discipline, kind, groups and weeks, and no id is lost. */
  private static void assertEqualContent(
      List<LessonSpec> older, List<LessonSpec> newer, LessonMatches match) {
    Map<String, LessonSpec> before = byId(older);
    Map<String, LessonSpec> after = byId(newer);
    match
        .newerByOlder()
        .forEach((o, n) -> assertThat(content(after.get(n))).isEqualTo(content(before.get(o))));
    assertThat(match.recognised() + match.removed()).isEqualTo(older.size());
    assertThat(match.recognised() + match.added()).isEqualTo(newer.size());
  }

  private static List<Object> content(LessonSpec spec) {
    return List.of(spec.teacher().id(), spec.subject(), spec.type(), spec.groups(), spec.weeks());
  }

  private static Map<String, LessonSpec> byId(List<LessonSpec> specs) {
    return specs.stream().collect(Collectors.toMap(LessonSpec::id, Function.identity()));
  }

  private static LessonSpec only(List<LessonSpec> specs, String subject) {
    return specs.stream()
        .filter(spec -> spec.subject().equals(subject))
        .collect(
            Collectors.collectingAndThen(
                Collectors.toList(),
                found -> {
                  assertThat(found).hasSize(1);
                  return found.getFirst();
                }));
  }

  private static List<Perfokarta> cards(PerfokartaExport export) {
    return export.getTeachers().stream()
        .flatMap(teacher -> teacher.getYears().stream())
        .flatMap(year -> year.getPerfokartas().stream())
        .toList();
  }

  private List<LessonSpec> card(PkRow... rows) {
    return card("t1", "ИВАН ИВАНОВ", rows);
  }

  private List<LessonSpec> card(String teacherId, String teacherName, PkRow... rows) {
    Perfokarta card =
        new Perfokarta()
            .id("pk")
            .semesterType("ZIMEN")
            .studyForm(new PkCodeText().code(1).text("Редовно"))
            .rows(List.of(rows));
    PkTeacher teacher =
        new PkTeacher()
            .teacherId(teacherId)
            .teacherName(teacherName)
            .years(List.of(new PkYear().year(2026).perfokartas(List.of(card))));
    return assembler.assemble(new PerfokartaExport().teachers(List.of(teacher))).lessons();
  }

  private List<LessonSpec> sports(SportClassInput... classes) {
    return assembler
        .assemble(new PerfokartaExport().teachers(List.of()).sportClasses(List.of(classes)))
        .lessons();
  }

  private static SportClassInput sport(String group, String teacher) {
    return new SportClassInput().specialty("СИТ").course(1).group(group).teacherName(teacher);
  }

  private static PkRow row(String activity, String discipline, String group) {
    return new PkRow()
        .discipline(new PkIdName().id(discipline).name(discipline))
        .kurs(new PkKurs()._int(1))
        .specialnost(new PkIdName().id("s").name("СИТ"))
        .activity(new PkTextName().name(activity).text(activity))
        .group(group)
        .room("")
        .multimediaPC("не")
        .multimediaLaptop("не")
        .unionNumber(0)
        .weeks("1-15")
        .semester(new PkCodeText().code(1).text("ПЪРВИ"))
        .studyForm(new PkCodeText().code(1).text("Редовно"));
  }
}
