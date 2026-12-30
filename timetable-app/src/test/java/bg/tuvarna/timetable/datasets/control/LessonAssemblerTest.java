package bg.tuvarna.timetable.datasets.control;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.Fixtures;
import bg.tuvarna.timetable.api.model.Perfokarta;
import bg.tuvarna.timetable.api.model.PerfokartaExport;
import bg.tuvarna.timetable.api.model.PkCodeText;
import bg.tuvarna.timetable.api.model.PkIdName;
import bg.tuvarna.timetable.api.model.PkKurs;
import bg.tuvarna.timetable.api.model.PkMembership;
import bg.tuvarna.timetable.api.model.PkRow;
import bg.tuvarna.timetable.api.model.PkTeacher;
import bg.tuvarna.timetable.api.model.PkTextName;
import bg.tuvarna.timetable.api.model.PkYear;
import bg.tuvarna.timetable.api.model.SportClassInput;
import bg.tuvarna.timetable.datasets.entity.BiweeklyRule;
import bg.tuvarna.timetable.datasets.entity.ImportCounts;
import bg.tuvarna.timetable.datasets.entity.ImportResult;
import bg.tuvarna.timetable.datasets.entity.ImportSettings;
import bg.tuvarna.timetable.datasets.entity.WeeklyCommitment;
import bg.tuvarna.timetable.planning.entity.BlockedTime;
import bg.tuvarna.timetable.planning.entity.LessonSpec;
import bg.tuvarna.timetable.planning.entity.LessonType;
import bg.tuvarna.timetable.planning.entity.RoomType;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.WeekParity;
import bg.tuvarna.timetable.planning.entity.WeekSet;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

class LessonAssemblerTest {

  private final LessonAssembler assembler =
      new LessonAssembler(Fixtures.settings(), Fixtures.rooms());

  @Nested
  class SampleData {
    private final ImportResult result = assembler.assemble(Fixtures.sampleExport());

    @Test
    void counts_match_the_spec() {
      var counts = result.counts();
      assertThat(counts.teachers()).isEqualTo(27);
      assertThat(counts.perfokartas()).isEqualTo(49);
      assertThat(counts.rows()).isEqualTo(646);
      assertThat(counts.fullTimeRows()).isEqualTo(605);
      assertThat(counts.partTimeRows()).isEqualTo(41);
      assertThat(counts.courseProjects()).isEqualTo(232);
      assertThat(counts.memberships()).isEqualTo(148);
      assertThat(counts.lessons()).isEqualTo(result.lessons().size()).isBetween(200, 300);
    }

    @Test
    void other_work_has_notes_and_councils_have_none() {
      List<WeeklyCommitment> liftable =
          result.commitments().stream().filter(WeeklyCommitment::liftable).toList();
      assertThat(liftable).hasSize(49).noneMatch(c -> c.notes().isEmpty());
      assertThat(liftable.stream().map(WeeklyCommitment::teacher).distinct()).hasSize(14);
      assertThat(liftable.stream().filter(c -> c.notes().size() == 2)).hasSize(5);
      assertThat(liftable.stream().flatMap(c -> c.notes().stream()).mapToInt(String::length).max())
          .hasValue(249);
      assertThat(result.commitments().stream().filter(c -> !c.liftable()))
          .isNotEmpty()
          .allMatch(c -> c.kind().contains("СЪВЕТ") && c.notes().isEmpty());
    }

    @Test
    void one_note_counts_the_14_teachers_with_a_noted_commitment() {
      assertThat(result.warnings().stream().filter(w -> w.contains("аетост с бележка")))
          .containsExactly(
              "Заетост с бележка при 14 преподаватели: бележката може да иска тези часове, вместо"
                  + " да ги забранява. Прегледайте ги в „Преподаватели“.");
    }

    @Test
    void every_part_time_row_becomes_part_time_sessions() {
      // 41 rows; lectures of subgroups а and б with the same weeks are one class (sample: 1-2, 1-3,
      // 1-7, 1-8 and 2-4 week ranges), one 3-hour session per week of the range (R9a).
      assertThat(result.partTimeLessons()).isNotEmpty().allMatch(spec -> spec.hours() == 3);
      assertThat(result.partTimeLessons())
          .allMatch(
              spec -> spec.groups().stream().allMatch(g -> g.specialty().endsWith(" (задочно)")));
      assertThat(result.lessons())
          .noneMatch(
              spec -> spec.groups().stream().anyMatch(g -> g.specialty().endsWith(" (задочно)")));
      long rowsCovered =
          result.partTimeLessons().stream()
              .filter(spec -> spec.id().endsWith("/s1"))
              .mapToLong(spec -> spec.groups().size())
              .sum();
      assertThat(rowsCovered).isEqualTo(41);
    }

    @Test
    void union_stream_is_one_lecture_for_every_listed_subgroup() {
      List<LessonSpec> network =
          result.lessons().stream()
              .filter(s -> s.subject().equals("Компютърни мрежи и Интернет"))
              .filter(s -> s.groups().size() == 8)
              .toList();
      assertThat(network).hasSize(1);
      assertThat(network.getFirst().groups())
          .extracting(StudentGroup::specialty)
          .contains("Киберсигурност", "Софтуерни и интернет технологии");
    }

    @Test
    void a_subgroup_listed_twice_gets_a_second_weekly_lecture() {
      long electronics =
          result.lessons().stream()
              .filter(s -> s.type() == LessonType.LECTURE)
              .filter(s -> s.subject().startsWith("Програмиране и използване на к"))
              .filter(s -> s.groups().stream().anyMatch(g -> g.specialty().equals("Електроника")))
              .filter(s -> s.groups().getFirst().language().equals("BULGARIAN"))
              .count();
      assertThat(electronics).isEqualTo(2);
    }

    @Test
    void every_class_has_a_class_length_of_2_or_3_hours() {
      assertThat(result.lessons()).allMatch(s -> s.hours() == 2 || s.hours() == 3);
      assertThat(result.lessons())
          .filteredOn(s -> s.groups().stream().noneMatch(g -> g.specialty().startsWith("Корабо")))
          .allMatch(s -> s.hours() == 2);
    }

    @Test
    void course_projects_and_part_time_are_not_planned() {
      assertThat(result.courseProjects()).hasSize(232);
      assertThat(result.lessons()).noneMatch(s -> s.subject().isBlank());
    }

    @Test
    void final_year_classes_end_by_week_10() {
      assertThat(result.lessons())
          .filteredOn(s -> s.groups().stream().allMatch(g -> g.course() == 4))
          .isNotEmpty()
          .allMatch(s -> s.weeks().lastWeek() <= 10 && s.lastTermWeek() == 10);
      assertThat(result.warnings()).anyMatch(w -> w.startsWith("Последен курс (4)"));
    }

    @Test
    void every_other_week_disciplines_from_the_official_sheets() {
      List<LessonSpec> pik =
          result.lessons().stream()
              .filter(s -> s.subject().equals("Програмиране и използване на компютри"))
              .filter(s -> s.type() == LessonType.LECTURE)
              .filter(s -> s.groups().getFirst().specialty().equals("Електроника"))
              .toList();
      assertThat(pik).isNotEmpty().allMatch(s -> s.weeks().parity() == WeekParity.ODD);
      assertThat(result.specialties()).anyMatch(s -> s.code().equals("СИТ"));
    }

    @Test
    void maritime_classes_end_by_week_10() {
      List<LessonSpec> maritime =
          result.lessons().stream()
              .filter(s -> s.groups().stream().anyMatch(g -> g.specialty().startsWith("Корабо")))
              .toList();
      assertThat(maritime).isNotEmpty().allMatch(s -> s.weeks().lastWeek() <= 10);
      assertThat(maritime).allMatch(s -> s.lastTermWeek() == 10);
      assertThat(result.warnings()).anyMatch(w -> w.startsWith("Морска специалност"));
    }

    @Test
    void every_room_spelling_in_the_sample_is_known() {
      assertThat(result.warnings()).noneMatch(w -> w.startsWith("Непозната зала"));
    }

    @Test
    void dated_memberships_become_absences_not_weekly_blocks() {
      assertThat(result.absences())
          .extracting(a -> a.date().toString())
          .contains("2026-09-09", "2026-09-15");
      assertThat(result.absences()).doesNotHaveDuplicates();
      assertThat(result.warnings()).anyMatch(w -> w.startsWith("Заетост без седмичен ден"));
      assertThat(result.teachers()).anyMatch(t -> !t.blocked().isEmpty());
    }
  }

  /** An export that holds a perfokarta twice (ticket #542). */
  @Nested
  class RepeatedPerfokartas {
    @Test
    void the_first_teacher_of_the_sample_twice_changes_nothing_but_the_warnings() {
      ImportResult sample = assembler.assemble(Fixtures.sampleExport());
      ImportResult twice = assembler.assemble(Fixtures.sampleWithFirstTeacherTwice());

      assertThat(twice.counts()).isEqualTo(sample.counts());
      assertThat(twice.lessons()).isEqualTo(sample.lessons());
      assertThat(twice.partTimeLessons()).isEqualTo(sample.partTimeLessons());
      assertThat(twice.courseProjects()).isEqualTo(sample.courseProjects());
      assertThat(twice.teachers()).isEqualTo(sample.teachers());
      assertThat(twice.absences()).isEqualTo(sample.absences());

      PkTeacher first = Fixtures.sampleExport().getTeachers().getFirst();
      String id = first.getYears().getFirst().getPerfokartas().getFirst().getId();
      List<String> added = new ArrayList<>(twice.warnings());
      added.removeAll(sample.warnings());
      assertThat(added)
          .singleElement()
          .asString()
          .startsWith("Повторена перфокарта")
          .contains(id, first.getTeacherName());
      assertThat(twice.warnings()).containsAll(sample.warnings());
    }

    @Test
    void every_repeated_perfokarta_is_named_once_however_often_it_is_there() {
      Perfokarta one = perfokarta("BULGARIAN", row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", ""));
      Perfokarta two = perfokarta("BULGARIAN", row("LAB_UPRAJNENIQ", "СИТ", 1, "1б", ""));
      PkTeacher colleague = teacher(one).teacherId("t-2").teacherName("ДРУГ ПРЕПОДАВАТЕЛ");
      ImportResult result =
          assembler.assemble(
              new PerfokartaExport()
                  .teachers(List.of(teacher(one, two, one), teacher(two), colleague)));

      assertThat(result.lessons()).extracting(LessonSpec::id).doesNotHaveDuplicates().hasSize(2);
      assertThat(result.counts().perfokartas()).isEqualTo(2);
      assertThat(result.counts().rows()).isEqualTo(2);
      assertThat(result.warnings())
          .hasSize(2)
          .allMatch(w -> w.contains("ИВАН ПЕТРОВ ИВАНОВ"))
          .anyMatch(w -> w.contains(one.getId()))
          .anyMatch(w -> w.contains(two.getId()));
    }

    @Test
    void a_teacher_of_two_departments_keeps_the_commitments_of_both_files() {
      Perfokarta shared = perfokarta("BULGARIAN", row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", ""));
      shared.setAdditionalMemberships(List.of(council("MONDAY")));
      Perfokarta other = perfokarta("BULGARIAN", row("LAB_UPRAJNENIQ", "СИТ", 1, "1б", ""));
      other.setAdditionalMemberships(List.of(council("TUESDAY")));
      ImportResult result =
          assembler.assemble(
              new PerfokartaExport().teachers(List.of(teacher(shared), teacher(shared, other))));

      assertThat(result.teachers()).hasSize(1);
      assertThat(result.teachers().getFirst().blocked()).hasSize(2);
      assertThat(result.lessons())
          .hasSize(2)
          .allMatch(s -> s.teacher().equals(result.teachers().getFirst()));
      assertThat(result.counts().teachers()).isEqualTo(1);
      assertThat(result.counts().memberships()).isEqualTo(2);
    }

    @Test
    void perfokartas_and_teachers_without_an_id_are_not_taken_for_the_same() {
      Perfokarta one = perfokarta("BULGARIAN", row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", "")).id(null);
      Perfokarta two = perfokarta("BULGARIAN", row("LAB_UPRAJNENIQ", "СИТ", 1, "1б", "")).id(null);
      ImportResult result =
          assembler.assemble(
              new PerfokartaExport()
                  .teachers(List.of(teacher(one).teacherId(null), teacher(two).teacherId(null))));

      assertThat(result.counts().teachers()).isEqualTo(2);
      assertThat(result.counts().perfokartas()).isEqualTo(2);
      assertThat(result.warnings()).isEmpty();
    }

    @Test
    void the_whole_university_has_no_repeated_perfokarta_and_keeps_its_counts() {
      ImportResult result = assembler.assemble(Fixtures.universityExport());

      assertThat(result.counts())
          .isEqualTo(new ImportCounts(470, 577, 3952, 3952, 0, 2437, 106, 0));
      assertThat(result.warnings()).noneMatch(w -> w.startsWith("Повторена перфокарта"));
    }

    private PkMembership council(String day) {
      return new PkMembership().syvet("ФС").dayOfTheWeek(day).duration("13:00 - 15:00");
    }
  }

  @Nested
  class Rules {
    @Test
    void r2_every_course_takes_2_hours() {
      assertThat(LessonAssembler.classLength(1, false)).isEqualTo(2);
      assertThat(LessonAssembler.classLength(3, false)).isEqualTo(2);
      assertThat(LessonAssembler.classLength(4, false)).isEqualTo(2);
    }

    @Test
    void r3_maritime_class_length() {
      assertThat(LessonAssembler.classLength(2, true)).isEqualTo(2);
      assertThat(LessonAssembler.classLength(3, true)).isEqualTo(3);
      assertThat(LessonAssembler.classLength(4, true)).isEqualTo(3);
    }

    @Test
    void labels() {
      assertThat(LessonAssembler.academicYear(2026)).isEqualTo("2026/2027");
      assertThat(LessonAssembler.academicYear(null)).isEmpty();
      assertThat(LessonAssembler.semester("ZIMEN")).isEqualTo("ЗИМЕН");
      assertThat(LessonAssembler.semester("LETEN")).isEqualTo("ЛЕТЕН");
      assertThat(LessonAssembler.semester("OTHER")).isEqualTo("OTHER");
      assertThat(LessonAssembler.semester(null)).isEmpty();
    }
  }

  @Nested
  class Synthetic {
    @Test
    void lecture_rows_of_one_stream_become_one_lecture() {
      ImportResult result =
          assemble(
              row("LECII", "СИТ", 2, "1а", "608 Е"),
              row("LECII", "СИТ", 2, "1б", "608 Е"),
              row("LECII", "СИТ", 2, "2а", "608 Е"));
      assertThat(result.lessons()).hasSize(1);
      LessonSpec lecture = result.lessons().getFirst();
      assertThat(lecture.groups())
          .extracting(StudentGroup::label)
          .containsExactly("1а", "1б", "2а");
      assertThat(lecture.studentCount()).isEqualTo(45);
      assertThat(lecture.allowedRoomIds()).containsExactly("608 Е");
      assertThat(lecture.requiredRoomType()).isNull();
      assertThat(lecture.semester()).isEqualTo("ЗИМЕН");
      assertThat(lecture.academicYear()).isEqualTo("2026/2027");
    }

    @Test
    void lab_rows_are_one_class_each_and_need_a_lab_when_no_room_is_named() {
      ImportResult result =
          assemble(
              row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", ""),
              row("LAB_UPRAJNENIQ", "СИТ", 1, "1б", null));
      assertThat(result.lessons()).hasSize(2);
      assertThat(result.lessons()).allMatch(s -> s.requiredRoomType() == RoomType.COMPUTER_LAB);
      assertThat(result.lessons()).allMatch(s -> s.groups().size() == 1);
    }

    @Test
    void union_rows_of_different_activities_stay_apart() {
      PkRow lecture = row("LECII", "СИТ", 2, "1а", "").unionNumber(1);
      PkRow other = row("LECII", "КС", 2, "1а", "").unionNumber(1);
      PkRow seminar = row("SEM_UPRAJNENIQ", "СИТ", 2, "1а", "").unionNumber(2);
      ImportResult result = assemble(lecture, other, seminar);
      assertThat(result.lessons()).hasSize(2);
      assertThat(result.lessons().getFirst().groups()).hasSize(2);
      assertThat(result.lessons().getLast().requiredRoomType()).isEqualTo(RoomType.SEMINAR_ROOM);
    }

    @Test
    void multimedia_flags_set_the_room_needs() {
      PkRow pc = row("LECII", "СИТ", 1, "1а", "").multimediaPC("да").multimediaLaptop("не");
      PkRow laptop = row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", "").multimediaLaptop("да");
      ImportResult result = assemble(pc, laptop);
      assertThat(result.lessons().getFirst().needsPc()).isTrue();
      assertThat(result.lessons().getFirst().needsProjector()).isTrue();
      assertThat(result.lessons().getLast().needsPc()).isFalse();
      assertThat(result.lessons().getLast().needsProjector()).isTrue();
    }

    @Test
    void department_room_and_unknown_room() {
      ImportResult result =
          assemble(
              row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", "Зала на СИТ"),
              row("LAB_UPRAJNENIQ", "СИТ", 1, "1б", "999 ТВ"));
      assertThat(result.lessons().getFirst().allowedRoomIds()).contains("408 ТВ");
      assertThat(result.lessons().getLast().allowedRoomIds()).isEmpty();
      assertThat(result.lessons().getLast().requiredRoomType()).isEqualTo(RoomType.COMPUTER_LAB);
      assertThat(result.warnings()).anyMatch(w -> w.contains("Непозната зала '999 ТВ'"));
    }

    @Test
    void other_maritime_specialties_keep_2_hours_but_end_by_week_10() {
      ImportResult result =
          assemble(row("LECII", "Корабостроене и морска техника", 3, "1а", "").weeks("1-15"));
      assertThat(result.lessons().getFirst().hours()).isEqualTo(2);
      assertThat(result.lessons().getFirst().weeks()).isEqualTo(WeekSet.range(1, 10));
    }

    @Test
    void maritime_courses_3_and_4_take_3_hours_and_end_by_week_10() {
      ImportResult result =
          assemble(
              row("LECII", "СИТ", 4, "1а", ""),
              row("LECII", "Корабоводене", 3, "1а", "").weeks("1-15"),
              row("LECII", "Корабоводене", 2, "1а", "").weeks("11-15"));
      assertThat(result.lessons()).extracting(LessonSpec::hours).containsExactly(2, 3, 2);
      assertThat(result.lessons().get(0).weeks()).isEqualTo(WeekSet.range(1, 10)); // final year
      assertThat(result.lessons().get(1).weeks()).isEqualTo(WeekSet.range(1, 10));
      assertThat(result.lessons().get(2).weeks()).isEqualTo(WeekSet.range(1, 10));
    }

    @Test
    void every_other_week_rule_puts_subgroup_b_in_even_weeks() {
      LessonAssembler biweekly =
          new LessonAssembler(
              new ImportSettings(
                  15,
                  List.of(),
                  10,
                  4,
                  10,
                  List.of(),
                  List.of(
                      new BiweeklyRule("СИТ", 1, "Дисциплина СИТ1", LessonType.LAB),
                      new BiweeklyRule("СИТ", 2, "Дисциплина СИТ2", LessonType.LECTURE))),
              Fixtures.rooms());
      ImportResult result =
          biweekly.assemble(
              new PerfokartaExport()
                  .teachers(
                      List.of(
                          teacher(
                              perfokarta(
                                  "BULGARIAN",
                                  row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", ""),
                                  row("LAB_UPRAJNENIQ", "СИТ", 1, "1б", ""),
                                  row("SEM_UPRAJNENIQ", "СИТ", 1, "1б", ""),
                                  row("LECII", "СИТ", 2, "1а", "").weeks("2-2"))))));
      assertThat(result.lessons())
          .extracting(s -> s.weeks().parity())
          .containsExactly(WeekParity.ODD, WeekParity.EVEN, WeekParity.EVERY, WeekParity.EVERY);
      assertThat(result.lessons().get(3).weeks()).isEqualTo(WeekSet.range(2, 2));
      assertThat(result.warnings()).anyMatch(w -> w.startsWith("Дисциплина през седмица"));
    }

    @Test
    void english_cohorts_are_different_students() {
      PerfokartaExport export = new PerfokartaExport();
      export.setTeachers(
          List.of(
              teacher(
                  perfokarta("BULGARIAN", row("LAB_UPRAJNENIQ", "СИТ", 2, "1а", "")),
                  perfokarta("ENGLISH", row("LAB_UPRAJNENIQ", "СИТ", 2, "1а", "")))));
      ImportResult result = assembler.assemble(export);
      assertThat(result.lessons()).hasSize(2);
      assertThat(result.lessons().get(0).groups())
          .doesNotContainAnyElementsOf(result.lessons().get(1).groups());
    }

    @Test
    void part_time_projects_and_unknown_activities() {
      PkRow partTime =
          row("LECII", "СИТ", 1, "1а", "").studyForm(new PkCodeText().code(3).text("Задочно"));
      PkRow project = row("PROEKT", "СИТ", 4, "1а", "408ТВ");
      PkRow unknown = row("PRAKTIKA", "СИТ", 1, "1а", "");
      ImportResult result = assemble(partTime, project, unknown);
      assertThat(result.lessons()).isEmpty();
      assertThat(result.partTimeLessons()).isNotEmpty();
      assertThat(result.counts().partTimeRows()).isEqualTo(1);
      assertThat(result.courseProjects()).hasSize(1);
      assertThat(result.courseProjects().getFirst().room()).isEqualTo("408ТВ");
      assertThat(result.warnings()).anyMatch(w -> w.contains("PRAKTIKA"));
    }

    @Test
    void a_part_time_row_is_one_3_hour_session_per_week_of_its_range() {
      PkRow lectureA =
          row("LECII", "СИТ", 1, "1а", "")
              .weeks("1-3")
              .studyForm(new PkCodeText().code(3).text("Задочно"));
      PkRow lectureB =
          row("LECII", "СИТ", 1, "1б", "")
              .weeks("1-3")
              .studyForm(new PkCodeText().code(3).text("Задочно"));
      ImportResult result = assemble(lectureA, lectureB);
      assertThat(result.lessons()).isEmpty();
      assertThat(result.partTimeLessons())
          .hasSize(3)
          .allSatisfy(spec -> {
            assertThat(spec.hours()).isEqualTo(3);
            assertThat(spec.type()).isEqualTo(LessonType.LECTURE);
            assertThat(spec.groups())
                .extracting(StudentGroup::label, StudentGroup::specialty)
                .containsExactly(
                    org.assertj.core.groups.Tuple.tuple("1а", "СИТ (задочно)"),
                    org.assertj.core.groups.Tuple.tuple("1б", "СИТ (задочно)"));
          });
      assertThat(result.partTimeLessons()).extracting(LessonSpec::id).doesNotHaveDuplicates();
    }

    @Test
    void an_unknown_room_of_a_part_time_class_is_reported() {
      PkRow partTime =
          row("LECII", "СИТ", 1, "1а", "999ТВ").studyForm(new PkCodeText().code(3).text("Задочно"));
      assertThat(assemble(partTime).warnings())
          .anyMatch(w -> w.contains("Непозната зала '999 ТВ'") && w.contains("задочно"));
    }

    @Test
    void a_part_time_lecture_for_several_specialties_is_one_stream() {
      // Sample: "Програмиране и използване на компютри" (weeks 1-7) for nine specialties of course
      // 1.
      PkCodeText partTime = new PkCodeText().code(3).text("Задочно");
      PkRow first = row("LECII", "СИТ", 1, "1а", "").weeks("1-7").studyForm(partTime);
      PkRow second = row("LECII", "КСТ", 1, "1а", "").weeks("1-7").studyForm(partTime);
      PkRow otherCourse = row("LECII", "КСТ", 2, "1а", "").weeks("1-7").studyForm(partTime);
      for (PkRow row : List.of(first, second, otherCourse)) {
        row.discipline(new PkIdName().id("d").name("Програмиране и използване на компютри"));
      }
      ImportResult result = assemble(first, second, otherCourse);
      assertThat(result.partTimeLessons()).hasSize(14);
      assertThat(result.partTimeLessons().stream().filter(spec -> spec.id().endsWith("/s1")))
          .extracting(spec -> spec.groups().size())
          .containsExactlyInAnyOrder(2, 1);
      assertThat(result.partTimeLessons().getFirst().groups())
          .extracting(StudentGroup::specialty)
          .containsExactly("КСТ (задочно)", "СИТ (задочно)");
    }

    @Test
    void multimedia_flags_set_the_room_needs_of_every_part_time_session() {
      ImportResult pc = assemble(partTimeLecture("1а").multimediaPC("да"));
      ImportResult laptop = assemble(partTimeLecture("1а").multimediaLaptop("да"));
      ImportResult neither = assemble(partTimeLecture("1а"));
      assertThat(pc.partTimeLessons())
          .hasSize(3)
          .allMatch(LessonSpec::needsProjector)
          .allMatch(LessonSpec::needsPc);
      assertThat(laptop.partTimeLessons())
          .hasSize(3)
          .allMatch(LessonSpec::needsProjector)
          .noneMatch(LessonSpec::needsPc);
      assertThat(neither.partTimeLessons())
          .hasSize(3)
          .noneMatch(LessonSpec::needsProjector)
          .noneMatch(LessonSpec::needsPc);
    }

    @Test
    void one_row_with_the_flag_is_enough_for_a_joined_part_time_class() {
      ImportResult first =
          assemble(partTimeLecture("1а").multimediaPC("да"), partTimeLecture("1б"));
      ImportResult last = assemble(partTimeLecture("1а"), partTimeLecture("1б").multimediaPC("да"));
      ImportResult laptop =
          assemble(partTimeLecture("1а").multimediaLaptop("да"), partTimeLecture("1б"));
      for (ImportResult result : List.of(first, last)) {
        assertThat(result.partTimeLessons())
            .hasSize(3)
            .allMatch(LessonSpec::needsProjector)
            .allMatch(LessonSpec::needsPc);
      }
      assertThat(laptop.partTimeLessons())
          .hasSize(3)
          .allMatch(LessonSpec::needsProjector)
          .noneMatch(LessonSpec::needsPc);
    }

    @Test
    void a_part_time_class_has_seats_for_all_its_subgroups() {
      int subgroupSize = Fixtures.settings().subgroupSize();
      // The label "2" is a whole group: two subgroups.
      ImportResult several = assemble(partTimeLecture("1а"), partTimeLecture("2"));
      assertThat(several.partTimeLessons())
          .hasSize(3)
          .allSatisfy(spec -> {
            assertThat(spec.groups()).hasSize(3);
            assertThat(spec.studentCount()).isEqualTo(3 * subgroupSize);
          });
      ImportResult unreadable = assemble(partTimeLecture("x"));
      assertThat(unreadable.partTimeLessons())
          .hasSize(3)
          .allSatisfy(spec -> {
            assertThat(spec.groups()).isEmpty();
            assertThat(spec.studentCount()).isEqualTo(subgroupSize);
          });
    }

    @Test
    void part_time_groups_are_not_the_full_time_groups() {
      PkRow fullTime = row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", "");
      PkRow partTime =
          row("LAB_UPRAJNENIQ", "СИТ", 1, "1а", "")
              .weeks("1")
              .studyForm(new PkCodeText().code(3).text("Задочно"));
      ImportResult result = assemble(fullTime, partTime);
      assertThat(result.lessons()).hasSize(1);
      assertThat(result.partTimeLessons()).hasSize(1);
      assertThat(result.partTimeLessons().getFirst().groups())
          .doesNotContainAnyElementsOf(result.lessons().getFirst().groups());
    }

    @Test
    void unreadable_groups_and_weeks_are_reported() {
      ImportResult result = assemble(row("LAB_UPRAJNENIQ", "СИТ", 1, "x", "").weeks("някога"));
      assertThat(result.warnings())
          .anyMatch(w -> w.startsWith("Неразпозната група 'x'"))
          .anyMatch(w -> w.startsWith("Неразпознати седмици"));
      assertThat(result.lessons().getFirst().weeks()).isEqualTo(WeekSet.fullTerm());
    }

    @Test
    void memberships_block_the_teacher_once() {
      PkMembership council =
          new PkMembership().syvet("ФС").dayOfTheWeek("MONDAY").duration("13:00 - 15:00");
      Perfokarta first = perfokarta("BULGARIAN", row("LECII", "СИТ", 1, "1а", ""));
      first.setAdditionalMemberships(List.of(council, council));
      ImportResult result =
          assembler.assemble(new PerfokartaExport().teachers(List.of(teacher(first))));
      assertThat(result.teachers().getFirst().blocked()).hasSize(1);
      assertThat(result.counts().memberships()).isEqualTo(2);
    }

    @Test
    void a_commitment_of_two_perfokartas_is_one_entry_with_the_different_notes() {
      Perfokarta first = perfokarta("BULGARIAN", row("LECII", "СИТ", 1, "1а", ""));
      first.setAdditionalMemberships(
          List.of(
              work("Друга заетост", "Сутрин не мога."),
              work(" Друга заетост ", "Сутрин\nне  мога."),
              work("Друга заетост", " ")));
      Perfokarta second = perfokarta("BULGARIAN", row("LECII", "СИТ", 1, "1б", ""));
      second.setAdditionalMemberships(
          List.of(
              work("Друга заетост", "Само следобед."),
              work("Друга заетост", "Сутрин не мога."),
              work("Съвет", null)));

      ImportResult result =
          assembler.assemble(new PerfokartaExport().teachers(List.of(teacher(first, second))));

      LocalTime from = LocalTime.of(8, 0);
      LocalTime to = LocalTime.of(10, 0);
      String name = result.teachers().getFirst().name();
      assertThat(result.commitments())
          .containsExactly(
              new WeeklyCommitment(
                  name,
                  DayOfWeek.MONDAY,
                  from,
                  to,
                  "Друга заетост",
                  List.of("Сутрин не мога.", "Само следобед.")),
              new WeeklyCommitment(name, DayOfWeek.MONDAY, from, to, "Съвет", List.of()));
      assertThat(result.teachers().getFirst().blocked())
          .extracting(BlockedTime::reason)
          .allMatch(reason -> Set.of("Друга заетост", "Съвет").contains(reason.strip()));
    }

    @Test
    void a_teacher_with_several_noted_commitments_counts_once_and_stays_unnamed() {
      ImportResult result =
          withMemberships(
              work("Друга заетост", "Само следобед."),
              work("Друга заетост", "Сутрин не мога.").dayOfTheWeek("FRIDAY"));

      assertThat(result.warnings())
          .containsExactly(
              "Заетост с бележка при 1 преподавател: бележката може да иска тези часове, вместо"
                  + " да ги забранява. Прегледайте ги в „Преподаватели“.");
    }

    @Test
    void two_teachers_with_a_noted_commitment_are_counted_in_the_plural() {
      Perfokarta first = perfokarta("BULGARIAN");
      first.setAdditionalMemberships(List.of(work("Друга заетост", "Само следобед.")));
      Perfokarta second = perfokarta("BULGARIAN");
      second.setAdditionalMemberships(List.of(work("Друга заетост", "Само следобед.")));
      PkTeacher other = teacher(second).teacherId("t-2").teacherName("МАРИЯ ИЗМИСЛЕНА");

      ImportResult result =
          assembler.assemble(new PerfokartaExport().teachers(List.of(teacher(first), other)));

      assertThat(result.warnings())
          .singleElement()
          .asString()
          .startsWith("Заетост с бележка при 2 преподаватели:");
    }

    @Test
    void a_council_with_a_note_and_other_work_without_one_give_no_note_on_the_data() {
      ImportResult result =
          withMemberships(
              work("Катедрен съвет", "В зала 1."),
              work("Друга заетост", " "),
              work("Друга заетост", null).dayOfTheWeek("FRIDAY"));

      assertThat(result.commitments()).hasSize(3);
      assertThat(result.warnings()).isEmpty();
    }

    private ImportResult withMemberships(PkMembership... memberships) {
      Perfokarta card = perfokarta("BULGARIAN");
      card.setAdditionalMemberships(List.of(memberships));
      return assembler.assemble(new PerfokartaExport().teachers(List.of(teacher(card))));
    }

    private PkMembership work(String kind, @Nullable String note) {
      return new PkMembership()
          .syvet(kind)
          .dayOfTheWeek("MONDAY")
          .duration("08:00 - 10:00")
          .zabelejka(note);
    }

    @Test
    void r8_sport_input_is_optional_and_covers_both_subgroups() {
      assertThat(assemble(row("LECII", "СИТ", 1, "1а", "")).lessons())
          .noneMatch(s -> s.type() == LessonType.SPORT);
      PerfokartaExport export =
          new PerfokartaExport()
              .teachers(List.of(teacher(perfokarta("BULGARIAN", row("LECII", "СИТ", 1, "1а", "")))))
              .sportClasses(
                  List.of(
                      new SportClassInput().specialty("СИТ").course(1).group("1"),
                      new SportClassInput()
                          .specialty("Корабоводене")
                          .course(3)
                          .group("2а")
                          .language("ENGLISH")
                          .teacherName("Треньор")
                          .weeks("1-15"),
                      new SportClassInput().specialty("СИТ").group("?")));
      ImportResult result = assembler.assemble(export);
      List<LessonSpec> sport =
          result.lessons().stream().filter(s -> s.type() == LessonType.SPORT).toList();
      assertThat(sport).hasSize(2);
      assertThat(sport.getFirst().groups())
          .extracting(StudentGroup::subgroup)
          .containsExactly("а", "б");
      assertThat(sport.getFirst().requiredRoomType()).isEqualTo(RoomType.SPORTS_HALL);
      assertThat(sport.getLast().hours()).isEqualTo(3);
      assertThat(sport.getLast().weeks().lastWeek()).isEqualTo(10);
      assertThat(sport.getLast().teacher().name()).isEqualTo("Треньор");
      assertThat(result.warnings()).anyMatch(w -> w.startsWith("Неразпозната група за спорт"));
    }

    @Test
    void missing_parts_of_the_document_are_tolerated() {
      PkTeacher bare = new PkTeacher().teacherId("t").teacherName("Без Карта");
      PkTeacher emptyYear =
          new PkTeacher().teacherId("u").teacherName("Празна").years(List.of(new PkYear()));
      Perfokarta bareCard = new Perfokarta().id("pk");
      PkTeacher bareCardTeacher =
          new PkTeacher()
              .teacherId("v")
              .teacherName("Карта")
              .years(List.of(new PkYear().year(2026).perfokartas(List.of(bareCard))));
      PkRow minimal = new PkRow().group("1а");
      Perfokarta minimalCard = new Perfokarta().id("pk2").rows(Arrays.asList(minimal, null));
      PkTeacher minimalTeacher =
          new PkTeacher()
              .teacherId("w")
              .teacherName("Минимум")
              .years(List.of(new PkYear().perfokartas(List.of(minimalCard))));
      ImportResult result =
          assembler.assemble(
              new PerfokartaExport()
                  .teachers(Arrays.asList(bare, emptyYear, bareCardTeacher, minimalTeacher, null)));
      assertThat(result.counts().teachers()).isEqualTo(4);
      assertThat(result.counts().perfokartas()).isEqualTo(2);
      assertThat(result.lessons()).isEmpty();
      assertThat(result.warnings()).anyMatch(w -> w.contains("Непознат вид занятие ''"));
      assertThat(assembler.assemble(new PerfokartaExport()).lessons()).isEmpty();
    }

    @Test
    void a_row_with_no_course_counts_as_course_1() {
      PkRow row = row("LECII", "СИТ", 1, "1а", "");
      row.setKurs(null);
      row.setUnionNumber(null);
      row.setStudyForm(null);
      assertThat(assemble(row).lessons().getFirst().groups().getFirst().course()).isEqualTo(1);
    }
  }

  /** Joined classes of groups whose terms end in different weeks (R2, R3; ticket #529). */
  @Nested
  class JoinedTerms {

    private static final String MARITIME = "Корабоводене";

    @Test
    void a_maritime_and_another_programme_keep_the_weeks_of_the_longer_term() {
      ImportResult result = assemble(joined(MARITIME, 2, "1-15"), joined("СИТ", 2, "1-15"));

      assertThat(result.lessons()).hasSize(1);
      LessonSpec lecture = result.lessons().getFirst();
      assertThat(lecture.weeks()).isEqualTo(WeekSet.fullTerm());
      assertThat(lecture.lastTermWeek()).isEqualTo(15);
      assertThat(lecture.weeksOf(group(MARITIME, 2))).isEqualTo(WeekSet.range(1, 10));
      assertThat(lecture.weeksOf(group("СИТ", 2))).isEqualTo(WeekSet.fullTerm());
    }

    @Test
    void courses_3_and_4_keep_the_weeks_of_course_3() {
      ImportResult result = assemble(joined("СИТ", 4, "1-15"), joined("СИТ", 3, "1-15"));

      LessonSpec lecture = result.lessons().getFirst();
      assertThat(lecture.weeks()).isEqualTo(WeekSet.fullTerm());
      assertThat(lecture.lastTermWeek()).isEqualTo(15);
      assertThat(lecture.weeksOf(group("СИТ", 4))).isEqualTo(WeekSet.range(1, 10));
      assertThat(lecture.weeksOf(group("СИТ", 3))).isEqualTo(WeekSet.fullTerm());
    }

    @Test
    void odd_weeks_stay_odd_in_both_cases() {
      WeekSet odd = WeekSet.fullTerm().oddWeeks();
      LessonSpec maritime =
          assemble(joined(MARITIME, 2, "1-15 нечетни"), joined("СИТ", 2, "1-15 нечетни"))
              .lessons()
              .getFirst();
      LessonSpec finalYear =
          assemble(joined("СИТ", 4, "1-15 нечетни"), joined("СИТ", 3, "1-15 нечетни"))
              .lessons()
              .getFirst();

      assertThat(maritime.weeks()).isEqualTo(odd);
      assertThat(maritime.weeksOf(group(MARITIME, 2)).weeks()).containsExactly(1, 3, 5, 7, 9);
      assertThat(maritime.weeksOf(group("СИТ", 2))).isEqualTo(odd);
      assertThat(finalYear.weeks()).isEqualTo(odd);
      assertThat(finalYear.weeksOf(group("СИТ", 4)).weeks()).containsExactly(1, 3, 5, 7, 9);
      assertThat(finalYear.weeksOf(group("СИТ", 3))).isEqualTo(odd);
    }

    @Test
    void the_note_names_only_the_groups_whose_weeks_are_cut() {
      ImportResult result = assemble(joined(MARITIME, 2, "1-15"), joined("СИТ", 2, "1-15"));

      assertThat(result.warnings())
          .containsExactly(
              "Общо занятие – седмици 1-15 са съкратени до 1-10 само за Корабоводене 2к. 1а:"
                  + " Обща дисциплина (ИВАН ПЕТРОВ ИВАНОВ)");
    }

    @Test
    void a_class_within_the_shorter_term_is_not_noted() {
      ImportResult result = assemble(joined(MARITIME, 2, "1-7"), joined("СИТ", 2, "1-7"));

      assertThat(result.warnings()).isEmpty();
      assertThat(result.lessons().getFirst().weeksOf(group(MARITIME, 2)))
          .isEqualTo(WeekSet.range(1, 7));
    }

    @Test
    void a_class_after_the_shorter_term_has_no_weeks_for_its_groups_and_says_so() {
      ImportResult result = assemble(joined(MARITIME, 2, "11-15"), joined("СИТ", 2, "11-15"));

      LessonSpec lecture = result.lessons().getFirst();
      assertThat(lecture.weeks()).isEqualTo(WeekSet.range(11, 15));
      assertThat(lecture.weeksOf(group(MARITIME, 2)).isEmpty()).isTrue();
      assertThat(result.warnings())
          .singleElement()
          .asString()
          .startsWith("Общо занятие – седмици 11-15 отпадат само за Корабоводене 2к. 1а:");
    }

    @Test
    void a_class_of_maritime_groups_only_is_cut_to_week_10_and_noted() {
      ImportResult result = assemble(joined(MARITIME, 1, "1-15"), joined(MARITIME, 2, "1-15"));

      LessonSpec lecture = result.lessons().getFirst();
      assertThat(lecture.groups()).hasSize(2);
      assertThat(lecture.weeks()).isEqualTo(WeekSet.range(1, 10));
      assertThat(lecture.lastTermWeek()).isEqualTo(10);
      assertThat(lecture.shorterTerms()).isEmpty();
      assertThat(result.warnings())
          .containsExactly(
              "Морска специалност – седмици 1-15 са съкратени до 1-10: Обща дисциплина (ИВАН"
                  + " ПЕТРОВ ИВАНОВ)");
    }

    @Test
    void no_group_of_the_whole_university_loses_weeks_of_its_own_term() {
      ImportSettings settings = Fixtures.settings();
      int joined = 0;
      Set<StudentGroup> longer = new HashSet<>();
      for (LessonSpec spec : assembler.assemble(Fixtures.universityExport()).lessons()) {
        List<Integer> terms = spec.groups().stream().map(g -> term(settings, g)).toList();
        if (terms.stream().distinct().count() < 2) {
          assertThat(spec.shorterTerms()).as(spec.id()).isEmpty();
          continue;
        }
        joined++;
        assertThat(spec.lastTermWeek()).as(spec.id()).isEqualTo(15);
        for (StudentGroup group : spec.groups()) {
          int last = spec.weeksOf(group).lastWeek();
          if (term(settings, group) == 15) {
            longer.add(group);
            // Every one of these classes runs to the end of the term: 15, or 14 for even weeks.
            assertThat(last).as(spec.id() + " " + group).isGreaterThanOrEqualTo(14);
          } else {
            assertThat(last).as(spec.id() + " " + group).isBetween(9, 10);
          }
        }
      }
      // The numbers of ticket #529.
      assertThat(joined).isEqualTo(41);
      assertThat(longer).hasSize(118);
    }

    private int term(ImportSettings settings, StudentGroup group) {
      return settings.lastWeek(group.course(), settings.isMaritime(group.specialty()));
    }

    private StudentGroup group(String specialty, int course) {
      return new StudentGroup(specialty, course, "BULGARIAN", "1", "а");
    }

    private PkRow joined(String specialty, int course, String weeks) {
      return row("LECII", specialty, course, "1а", "")
          .discipline(new PkIdName().id("d").name("Обща дисциплина"))
          .unionNumber(1)
          .weeks(weeks);
    }
  }

  // ------------------------------------------------------------------ builders

  private ImportResult assemble(PkRow... rows) {
    return assembler.assemble(
        new PerfokartaExport().teachers(List.of(teacher(perfokarta("BULGARIAN", rows)))));
  }

  private static PkTeacher teacher(Perfokarta... perfokartas) {
    return new PkTeacher()
        .teacherId("t-1")
        .teacherName("ИВАН ПЕТРОВ ИВАНОВ")
        .departmentName("Софтуерни и интернет технологии")
        .years(List.of(new PkYear().year(2026).perfokartas(List.of(perfokartas))));
  }

  private static int cards;

  private static Perfokarta perfokarta(String language, PkRow... rows) {
    return new Perfokarta()
        .id("pk-" + (++cards))
        .semesterType("ZIMEN")
        .language(language)
        .studyForm(new PkCodeText().code(1).text("Редовно"))
        .rows(new ArrayList<>(List.of(rows)));
  }

  /**
   * A part-time lecture of weeks 1-3; such rows of one perfokarta are one class of three sessions.
   */
  private static PkRow partTimeLecture(String group) {
    return row("LECII", "СИТ", 1, group, "")
        .weeks("1-3")
        .studyForm(new PkCodeText().code(3).text("Задочно"));
  }

  private static PkRow row(
      String activity, String specialty, int course, String group, String room) {
    return new PkRow()
        .discipline(new PkIdName().id("d").name("Дисциплина " + specialty + course))
        .kurs(new PkKurs()._int(course))
        .specialnost(new PkIdName().id("s").name(specialty))
        .activity(new PkTextName().name(activity).text(activity))
        .group(group)
        .room(room)
        .multimediaPC("не")
        .multimediaLaptop("не")
        .unionNumber(0)
        .weeks("1-15")
        .semester(new PkCodeText().code(1).text("ПЪРВИ"))
        .studyForm(new PkCodeText().code(1).text("Редовно"));
  }
}
