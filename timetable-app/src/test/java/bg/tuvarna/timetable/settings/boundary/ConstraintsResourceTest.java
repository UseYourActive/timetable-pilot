package bg.tuvarna.timetable.settings.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;

import bg.tuvarna.timetable.exams.entity.ExamRule;
import bg.tuvarna.timetable.planning.entity.Rule;
import io.quarkus.test.junit.QuarkusTest;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** The planning rules as configured under timetable.constraints (F3), read without a login. */
@QuarkusTest
@Tag("component")
class ConstraintsResourceTest {

  @Test
  void every_rule_of_both_solvers_is_returned_with_level_weight_and_description() {
    List<String> ids =
        given()
            .get("/api/constraints")
            .then()
            .statusCode(200)
            .extract()
            .jsonPath()
            .getList("id", String.class);
    List<String> expected =
        Stream.concat(
                Stream.of(Rule.values()).map(Rule::id),
                Stream.of(ExamRule.values()).map(ExamRule::id))
            .toList();
    assertThat(ids).containsExactlyElementsOf(expected);

    given()
        .get("/api/constraints")
        .then()
        .body("find { it.id == 'room-conflict' }.specRule", equalTo("R10"))
        .body("find { it.id == 'room-conflict' }.description", equalTo("Конфликт на зала"))
        .body("find { it.id == 'room-conflict' }.solver", equalTo("TIMETABLE"))
        .body("find { it.id == 'room-conflict' }.level", equalTo("HARD"))
        .body("find { it.id == 'room-conflict' }.weight", equalTo(1))
        .body("find { it.id == 'exam-spread' }.solver", equalTo("EXAM"))
        .body("find { it.id == 'exam-spread' }.level", equalTo("SOFT"))
        .body("find { it.id == 'exam-room-weekly-class' }.level", equalTo("HARD"))
        .body("find { it.id == 'exam-room-weekly-class' }.weight", equalTo(1))
        .body("find { it.id == 'exam-teacher-weekly-class' }.level", equalTo("SOFT"))
        .body("find { it.id == 'exam-teacher-weekly-class' }.weight", equalTo(20));
  }

  @Test
  void the_rule_that_keeps_exams_in_place_has_its_number_level_weight_and_description() {
    // application.properties: timetable.constraints.exam-keep-placement.weight=2
    given()
        .get("/api/constraints")
        .then()
        .statusCode(200)
        .body("find { it.id == 'exam-keep-placement' }.specRule", equalTo("E19"))
        .body("find { it.id == 'exam-keep-placement' }.solver", equalTo("EXAM"))
        .body("find { it.id == 'exam-keep-placement' }.level", equalTo("SOFT"))
        .body("find { it.id == 'exam-keep-placement' }.weight", equalTo(2))
        .body(
            "find { it.id == 'exam-keep-placement' }.description",
            equalTo("Изпит, преместен от предишното си място"));
  }

  @Test
  void a_weight_changed_in_the_configuration_appears_next_to_its_default() {
    // application.properties: timetable.constraints.lectures-only-day.weight=20,
    // timetable.constraints.exam-teacher-unwanted.weight=10
    given()
        .get("/api/constraints")
        .then()
        .statusCode(200)
        .body("find { it.id == 'lectures-only-day' }.weight", equalTo(20))
        .body("find { it.id == 'lectures-only-day' }.defaultWeight", equalTo(1))
        .body("find { it.id == 'lectures-only-day' }.level", equalTo("SOFT"))
        .body("find { it.id == 'lectures-only-day' }.defaultLevel", equalTo("SOFT"))
        .body("find { it.id == 'exam-teacher-unwanted' }.weight", equalTo(10))
        .body("find { it.id == 'teacher-gaps' }.weight", equalTo(1));
  }

  @Test
  void the_rule_against_single_class_days_has_its_number_level_weight_and_description() {
    // application.properties: timetable.constraints.single-class-day.weight=5
    given()
        .get("/api/constraints")
        .then()
        .statusCode(200)
        .body("find { it.id == 'single-class-day' }.specRule", equalTo("R17"))
        .body("find { it.id == 'single-class-day' }.level", equalTo("SOFT"))
        .body("find { it.id == 'single-class-day' }.weight", equalTo(5))
        .body(
            "find { it.id == 'single-class-day' }.description",
            equalTo("Ден само с едно занятие за група"));
  }

  @Test
  void the_rule_against_short_nights_has_its_number_level_weight_and_description() {
    // application.properties: timetable.constraints.short-night.weight=5
    given()
        .get("/api/constraints")
        .then()
        .statusCode(200)
        .body("find { it.id == 'short-night' }.specRule", equalTo("R18"))
        .body("find { it.id == 'short-night' }.level", equalTo("SOFT"))
        .body("find { it.id == 'short-night' }.weight", equalTo(5))
        .body(
            "find { it.id == 'short-night' }.description",
            equalTo("Начало в 7:15 след ден, завършил в 19:00 или по-късно, за група"));
  }

  @Test
  void the_rule_against_changes_of_building_has_its_number_level_weight_and_description() {
    // application.properties: timetable.constraints.building-change.weight=1
    given()
        .get("/api/constraints")
        .then()
        .statusCode(200)
        .body("find { it.id == 'building-change' }.specRule", equalTo("R19"))
        .body("find { it.id == 'building-change' }.level", equalTo("SOFT"))
        .body("find { it.id == 'building-change' }.weight", equalTo(1))
        .body(
            "find { it.id == 'building-change' }.description",
            equalTo("Смяна на сграда между две поредни занятия на група или преподавател"));
  }

  @Test
  void the_rule_against_long_teacher_days_has_its_number_level_weight_and_description() {
    // application.properties: timetable.constraints.teacher-daily-hours.weight=5
    given()
        .get("/api/constraints")
        .then()
        .statusCode(200)
        .body("find { it.id == 'teacher-daily-hours' }.specRule", equalTo("R20"))
        .body("find { it.id == 'teacher-daily-hours' }.level", equalTo("SOFT"))
        .body("find { it.id == 'teacher-daily-hours' }.weight", equalTo(5))
        .body(
            "find { it.id == 'teacher-daily-hours' }.description",
            equalTo("Над 8 учебни часа на ден за преподавател"));
  }
}
