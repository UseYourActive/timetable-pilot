package bg.tuvarna.timetable.datasets.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.datasets.entity.BiweeklyRule;
import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.planning.entity.LessonType;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ReferenceTablesTest {

  @Test
  void bundled_specialty_table_has_codes_and_streams() {
    List<SpecialtyInfo> table =
        ReferenceTables.specialties(ReferenceTables.read(Optional.empty(), "specialties.csv"));
    SpecialtyInfo sit =
        table.stream().filter(s -> s.code().equals("СИТ")).findFirst().orElseThrow();
    assertThat(sit.name()).isEqualTo("Софтуерни и интернет технологии");
    assertThat(sit.streamFor("BULGARIAN")).isEqualTo("VI");
    assertThat(sit.streamFor("ENGLISH")).isEqualTo("VIII");
  }

  @Test
  void bundled_every_other_week_rules_parse() {
    List<BiweeklyRule> rules =
        ReferenceTables.biweekly(
            ReferenceTables.read(Optional.empty(), "biweekly-disciplines.csv"));
    assertThat(rules)
        .contains(
            new BiweeklyRule(
                "Електроника", 1, "Програмиране и използване на компютри", LessonType.LECTURE));
  }

  @Test
  void a_file_replaces_the_bundled_table(@TempDir Path dir) throws Exception {
    Path file = dir.resolve("b.csv");
    Files.writeString(file, "# comment\nspecialty;course;discipline;type\n\nСИТ; 2 ;ООП;LAB\n");
    assertThat(ReferenceTables.biweekly(ReferenceTables.read(Optional.of(file.toString()), "x")))
        .containsExactly(new BiweeklyRule("СИТ", 2, "ООП", LessonType.LAB));
    assertThat(ReferenceTables.specialties("name;code\nИме;КОД\n"))
        .containsExactly(new SpecialtyInfo("Име", "КОД", "", ""));
  }

  @Test
  void spaces_around_a_field_do_not_belong_to_it() {
    assertThat(ReferenceTables.specialties("name;code;stream\nИме ; КОД ; VI\n"))
        .containsExactly(new SpecialtyInfo("Име", "КОД", "VI", ""));
  }

  @Test
  void bad_tables_are_rejected() {
    assertThatThrownBy(() -> ReferenceTables.biweekly("h\nСИТ;две;ООП;LAB"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> ReferenceTables.biweekly("h\nСИТ;2;ООП;PRACTICE"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> ReferenceTables.specialties("h\nсамо"))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> ReferenceTables.read(Optional.empty(), "no-such.csv"))
        .isInstanceOf(IllegalStateException.class);
    assertThatThrownBy(() -> ReferenceTables.read(Optional.of("no/such/file.csv"), "x"))
        .isInstanceOf(UncheckedIOException.class);
    assertThat(ReferenceTables.read(Optional.of(" "), "specialties.csv")).contains("СИТ");
  }

  @Test
  void settings_pick_the_term_and_the_rules() {
    ImportSettings settings =
        new ImportSettings(
            15,
            List.of("Корабоводене"),
            10,
            4,
            10,
            List.of(new SpecialtyInfo("СИТ", "СИТ", "VI", "VIII")),
            List.of(new BiweeklyRule("СИТ", 1, "Физика", LessonType.LAB)));
    assertThat(settings.lastWeek(4, false)).isEqualTo(10);
    assertThat(settings.lastWeek(3, false)).isEqualTo(15);
    assertThat(settings.lastWeek(1, true)).isEqualTo(10);
    assertThat(settings.isBiweekly("СИТ", 1, "Физика", LessonType.LAB)).isTrue();
    assertThat(settings.isBiweekly("СИТ", 1, "Физика", LessonType.LECTURE)).isFalse();
    assertThat(settings.specialty("СИТ")).isPresent();
    assertThat(settings.specialty("Друга")).isEmpty();
    assertThat(new ImportSettings(15, List.of(), 10).lastWeek(4, false)).isEqualTo(15);
  }
}
