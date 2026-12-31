package bg.tuvarna.timetable.planning.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.datasets.control.ImportConfig;
import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import bg.tuvarna.timetable.datasets.entity.SpecialtyInfo;
import bg.tuvarna.timetable.planning.entity.DailyHoursLimits;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.TeacherHoursLimit;
import io.smallrye.config.WithDefault;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Properties;
import org.junit.jupiter.api.Test;

/** The daily-hours limits of R6 per specialty and course (#21). */
class DailyHoursTest {

  private static final List<String> KNOWN =
      Fixtures.settings().specialties().stream().map(SpecialtyInfo::name).toList();

  private static StudentGroup group(String specialty, int course, String language) {
    return new StudentGroup(specialty, course, language, "1", "а");
  }

  @Test
  void the_default_is_six_hours() {
    assertThat(DailyHoursLimits.DEFAULT.defaultHours()).isEqualTo(6);
    assertThat(DayLoad.MAX_HOURS_PER_DAY).isEqualTo(6);
    assertThat(DailyHoursLimits.DEFAULT.hoursFor(group("Корабоводене", 4, "BULGARIAN")))
        .isEqualTo(6);
  }

  @Test
  void a_listed_programme_gets_its_limit_for_its_course_only_in_every_language() {
    DailyHoursLimits limits = DailyHoursLimits.parse(6, List.of("Корабоводене;4;7"), KNOWN);

    assertThat(limits.hoursFor(group("Корабоводене", 4, "BULGARIAN"))).isEqualTo(7);
    assertThat(limits.hoursFor(group("Корабоводене", 4, "ENGLISH"))).isEqualTo(7);
    assertThat(limits.isListed(group("Корабоводене", 4, "ENGLISH"))).isTrue();
    assertThat(limits.hoursFor(group("Корабоводене", 3, "BULGARIAN"))).isEqualTo(6);
    assertThat(limits.isListed(group("Корабоводене", 3, "BULGARIAN"))).isFalse();
    assertThat(limits.hoursFor(group("Киберсигурност", 4, "BULGARIAN"))).isEqualTo(6);
  }

  @Test
  void the_specialty_is_matched_like_the_other_specialty_settings() {
    DailyHoursLimits limits =
        DailyHoursLimits.parse(6, List.of(" корабостроене  и морска техника ;2;8"), KNOWN);
    assertThat(limits.hoursFor(group("Корабостроене и морска техника", 2, "BULGARIAN")))
        .isEqualTo(8);
    DailyHoursLimits prefix =
        new DailyHoursLimits(6, List.of(new DailyHoursLimits.Limit("Корабостроене", 2, 8)));
    assertThat(prefix.hoursFor(group("Корабостроене и морска техника", 2, "BULGARIAN")))
        .isEqualTo(8);
    assertThat(prefix.hoursFor(group("Корабостроенето", 2, "BULGARIAN"))).isEqualTo(6);
  }

  /** Configuration with the given entries. */
  private static DailyHours.Config config(String... entries) {
    return config(8, entries);
  }

  private static DailyHours.Config config(int teacherLimit, String... entries) {
    return new DailyHours.Config() {
      @Override
      public int defaultLimit() {
        return 6;
      }

      @Override
      public Optional<List<String>> limits() {
        return Optional.of(List.of(entries));
      }

      @Override
      public int teacherLimit() {
        return teacherLimit;
      }
    };
  }

  /** The import settings of the tests, with the bundled specialties.csv. */
  private static final ImportConfig IMPORT =
      new ImportConfig() {
        @Override
        public ImportSettings settings() {
          return Fixtures.settings();
        }

        @Override
        public int subgroupSize() {
          return 15;
        }

        @Override
        public List<String> maritimeSpecialties() {
          return List.of();
        }

        @Override
        public List<String> longClassSpecialties() {
          return List.of();
        }

        @Override
        public int maritimeLastWeek() {
          return 10;
        }

        @Override
        public int finalYearCourse() {
          return 4;
        }

        @Override
        public int finalYearLastWeek() {
          return 10;
        }

        @Override
        public Optional<String> specialtiesFile() {
          return Optional.empty();
        }

        @Override
        public Optional<String> biweeklyFile() {
          return Optional.empty();
        }
      };

  @Test
  void an_unknown_specialty_gives_a_clear_error_at_startup() {
    DailyHours.Config config = config("Изкуствен интелект;1;7", "Астрономия;1;7");
    assertThatThrownBy(() -> new DailyHours(config, IMPORT))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage(
            "Unknown specialty 'Астрономия' in timetable.daily-hours.limits: it is not a specialty"
                + " name in specialties.csv");
  }

  @Test
  void known_specialties_start_with_their_limits() {
    DailyHours hours = new DailyHours(config("Изкуствен интелект;1;7"), IMPORT);
    assertThat(hours.limits().hoursFor(group("Изкуствен интелект", 1, "BULGARIAN"))).isEqualTo(7);
    assertThat(hours.limits().defaultHours()).isEqualTo(6);
  }

  @Test
  void the_limit_of_the_teachers_is_the_configured_one() {
    assertThat(new DailyHours(config(6), IMPORT).teacherLimit())
        .isEqualTo(new TeacherHoursLimit(6));
  }

  @Test
  void the_limit_of_the_teachers_is_eight_by_default() throws Exception {
    assertThat(TeacherHoursLimit.DEFAULT.hours()).isEqualTo(8);
    assertThat(DailyHours.of(DailyHoursLimits.DEFAULT).teacherLimit().hours()).isEqualTo(8);
    assertThat(
            DailyHours.Config.class
                .getMethod("teacherLimit")
                .getAnnotation(WithDefault.class)
                .value())
        .isEqualTo("8");
    assertThat(SampleSolveRun.teacherHoursLimit()).isEqualTo(TeacherHoursLimit.DEFAULT);
  }

  @Test
  void a_limit_of_the_teachers_below_one_names_the_key_at_startup() {
    DailyHours.Config zero = config(0);
    assertThatThrownBy(() -> new DailyHours(zero, IMPORT))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("timetable.daily-hours.teacher-limit must be at least 1: 0");
    assertThat(new DailyHours(config(1), IMPORT).teacherLimit().hours()).isEqualTo(1);
  }

  @Test
  void a_malformed_entry_names_itself() {
    assertThatThrownBy(() -> DailyHoursLimits.parse(6, List.of("Корабоводене;4"), KNOWN))
        .hasMessageContaining("'Корабоводене;4'")
        .hasMessageContaining("specialty;course;hours");
    assertThatThrownBy(() -> DailyHoursLimits.parse(6, List.of("Корабоводене;IV;7"), KNOWN))
        .hasMessageContaining("must be numbers");
    assertThatThrownBy(() -> DailyHoursLimits.parse(6, List.of("Корабоводене;4;0"), KNOWN))
        .hasMessageContaining("must be positive");
  }

  @Test
  void the_configured_programmes_are_known_and_each_week_fits() throws IOException {
    Properties properties = new Properties();
    try (InputStream in =
        Objects.requireNonNull(
            getClass().getClassLoader().getResourceAsStream("application.properties"))) {
      properties.load(new InputStreamReader(in, StandardCharsets.UTF_8));
    }
    assertThat(properties.getProperty("timetable.daily-hours.default-limit")).isEqualTo("6");
    List<String> entries =
        Arrays.stream(properties.getProperty("timetable.daily-hours.limits").split(","))
            .map(String::trim)
            .toList();

    DailyHoursLimits limits = DailyHoursLimits.parse(6, entries, KNOWN);

    // The programmes above 30 hours a week in data/umo/zimen-export.json (WeeklyLoadCheck)
    assertThat(limits.limits())
        .extracting(DailyHoursLimits.Limit::specialty, DailyHoursLimits.Limit::course)
        .containsExactlyInAnyOrder(
            org.assertj.core.groups.Tuple.tuple("ЕОК", 1),
            org.assertj.core.groups.Tuple.tuple("ИКТ", 1),
            org.assertj.core.groups.Tuple.tuple("Изкуствен интелект", 1),
            org.assertj.core.groups.Tuple.tuple("Корабоводене", 4),
            org.assertj.core.groups.Tuple.tuple("Топлотехника и инвестиционно проектиране", 1));
    assertThat(limits.limits()).allSatisfy(limit -> assertThat(limit.hours()).isEqualTo(7));
  }

  @Test
  void the_bean_reads_fixed_limits() {
    DailyHoursLimits limits = DailyHoursLimits.parse(6, List.of("ЕОК;1;7"), KNOWN);
    assertThat(DailyHours.of(limits).limits()).isSameAs(limits);
  }
}
