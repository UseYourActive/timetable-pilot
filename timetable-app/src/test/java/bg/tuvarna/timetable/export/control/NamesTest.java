package bg.tuvarna.timetable.export.control;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class NamesTest {

  @Test
  void abbreviations_take_initials_of_significant_words() {
    assertThat(Names.abbreviation("Компютърни мрежи и Интернет")).isEqualTo("КМИ");
    assertThat(Names.abbreviation("Софтуерни и интернет технологии")).isEqualTo("СИТ");
    assertThat(Names.abbreviation("Програмиране на мобилни и Интернет устройства"))
        .isEqualTo("ПМИУ");
    assertThat(Names.abbreviation("Обектно-ориентирано програмиране - 1 част")).isEqualTo("ООП1Ч");
    assertThat(Names.abbreviation("Киберсигурност")).isEqualTo("Киберсигурност");
    assertThat(Names.abbreviation("и на")).isEqualTo("и на");
  }

  @Test
  void teacher_names_are_shortened_to_initial_and_family_name() {
    assertThat(Names.shortTeacher("РОСЕН СТЕФАНОВ РАДКОВ")).isEqualTo("Р. Радков");
    assertThat(Names.shortTeacher("Нели Ананиева Арабаджиева-Калчева"))
        .isEqualTo("Н. Арабаджиева-Калчева");
    assertThat(Names.shortTeacher("Спорт")).isEqualTo("Спорт");
    assertThat(Names.shortTeacher(" ")).isEqualTo(" ");
  }

  @Test
  void courses_in_roman_numerals() {
    assertThat(Names.roman(1)).isEqualTo("I");
    assertThat(Names.roman(4)).isEqualTo("IV");
    assertThat(Names.roman(0)).isEqualTo("0");
    assertThat(Names.roman(12)).isEqualTo("12");
  }
}
