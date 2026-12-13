package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.api.model.SubstitutionNeed;
import bg.tuvarna.timetable.planning.entity.DatedAbsence;
import bg.tuvarna.timetable.planning.entity.Substitution;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import org.junit.jupiter.api.Test;

class SubstitutionMappingTest {

  private static final DatedAbsence ABSENCE =
      new DatedAbsence(
          "t1", LocalDate.of(2026, 9, 15), LocalTime.of(9, 0), LocalTime.of(17, 0), "ДЗ");

  @Test
  void a_class_to_cover() {
    var lesson = lesson().hours(3).at(DayOfWeek.TUESDAY, 11).in(HALL).build();
    SubstitutionNeed need =
        TimetablesResource.substitution(new Substitution(ABSENCE, "Име", 1, lesson));
    assertThat(need.getStatus()).isEqualTo(SubstitutionNeed.StatusEnum.NEEDED);
    assertThat(need.getDayLabel()).isEqualTo("вторник");
    assertThat(need.getStart()).isEqualTo("17:15");
    assertThat(need.getEnd()).isEqualTo("20:00");
    assertThat(need.getRoom()).isEqualTo("608 Е");
    assertThat(need.getGroups()).isNotEmpty();
  }

  @Test
  void no_class_or_outside_the_term() {
    assertThat(
            TimetablesResource.substitution(new Substitution(ABSENCE, "Име", 1, null)).getStatus())
        .isEqualTo(SubstitutionNeed.StatusEnum.NO_CLASS);
    DatedAbsence allDay =
        new DatedAbsence("t1", LocalDate.of(2026, 9, 9), LocalTime.MIN, LocalTime.MAX, "");
    SubstitutionNeed outside =
        TimetablesResource.substitution(new Substitution(allDay, "Име", 0, null));
    assertThat(outside.getStatus()).isEqualTo(SubstitutionNeed.StatusEnum.OUTSIDE_TERM);
    assertThat(outside.getTo()).isEqualTo("24:00");
    assertThat(outside.getFrom()).isEqualTo("00:00");
  }
}
