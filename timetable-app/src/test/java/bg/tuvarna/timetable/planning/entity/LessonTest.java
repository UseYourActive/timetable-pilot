package bg.tuvarna.timetable.planning.entity;

import static bg.tuvarna.timetable.planning.control.LessonMother.A;
import static bg.tuvarna.timetable.planning.control.LessonMother.B;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL;
import static bg.tuvarna.timetable.planning.control.LessonMother.HALL_2;
import static bg.tuvarna.timetable.planning.control.LessonMother.LAB;
import static bg.tuvarna.timetable.planning.control.LessonMother.SEMINAR;
import static bg.tuvarna.timetable.planning.control.LessonMother.lesson;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.List;
import org.junit.jupiter.api.Test;

class LessonTest {

  @Test
  void placed_lesson_knows_its_hours() {
    Lesson lesson = lesson().hours(3).at(DayOfWeek.WEDNESDAY, 7).build();
    assertThat(lesson.isAssigned()).isTrue();
    assertThat(lesson.getDay()).isEqualTo(DayOfWeek.WEDNESDAY);
    assertThat(lesson.getStartHour()).isEqualTo(7);
    assertThat(lesson.getEndHour()).isEqualTo(10);
    assertThat(lesson.getHours()).isEqualTo(3);
    assertThat(lesson.getCandidateRooms()).containsExactly(HALL);
    assertThat(lesson.toString()).startsWith("л. Тест");
  }

  @Test
  void unplaced_lesson_refuses_slot_access() {
    Lesson lesson = new Lesson(lesson().spec(), List.of(HALL));
    assertThat(lesson.isAssigned()).isFalse();
    assertThat(lesson.getTimeslot()).isNull();
    assertThat(lesson.getRoom()).isNull();
    assertThatThrownBy(lesson::slot).isInstanceOf(NullPointerException.class);
    assertThatThrownBy(lesson::assignedRoom).isInstanceOf(NullPointerException.class);
    lesson.setTimeslot(new Timeslot(DayOfWeek.MONDAY, 1));
    assertThat(lesson.isAssigned()).isFalse();
    lesson.setRoom(HALL);
    assertThat(lesson.isAssigned()).isTrue();
  }

  @Test
  void clashes_need_same_day_overlapping_hours_and_weeks() {
    Lesson base = lesson().hours(3).at(DayOfWeek.MONDAY, 1).build();
    assertThat(base.clashesWith(lesson().at(DayOfWeek.MONDAY, 3).build())).isTrue();
    assertThat(base.clashesWith(lesson().at(DayOfWeek.MONDAY, 5).build())).isFalse();
    assertThat(base.clashesWith(lesson().at(DayOfWeek.TUESDAY, 1).build())).isFalse();
    assertThat(
            base.clashesWith(lesson().weeks(WeekSet.range(1, 1)).at(DayOfWeek.MONDAY, 1).build()))
        .isTrue();
    Lesson firstHalf = lesson().weeks(WeekSet.range(1, 7)).at(DayOfWeek.MONDAY, 1).build();
    assertThat(firstHalf.clashesWith(lesson().weeks(WeekSet.range(8, 15)).build())).isFalse();
  }

  @Test
  void shared_subgroups() {
    Lesson ab = lesson().groups(A, B).build();
    assertThat(ab.sharesGroupWith(lesson().groups(B).build())).isTrue();
    assertThat(lesson().groups(A).build().sharesGroupWith(lesson().groups(B).build())).isFalse();
  }

  @Test
  void spec_accepts_rooms_that_meet_every_need() {
    LessonSpec lab =
        lesson().requires(RoomType.COMPUTER_LAB).students(30).pc(true).projector(true).spec();
    assertThat(lab.accepts(LAB)).isTrue();
    assertThat(lab.accepts(HALL)).isFalse(); // wrong type
    LessonSpec named = lesson().allowedRooms("212 Е").projector(true).spec();
    assertThat(named.accepts(HALL_2)).isTrue();
    assertThat(named.accepts(HALL)).isFalse(); // not named
    assertThat(lesson().students(100).spec().accepts(LAB)).isFalse(); // too small
    assertThat(lesson().projector(true).spec().accepts(SEMINAR)).isFalse(); // no projector
    assertThat(lesson().pc(true).spec().accepts(HALL_2)).isFalse(); // no computer
  }

  @Test
  void spec_sorts_groups_and_rejects_zero_hours() {
    assertThat(lesson().groups(B, A).spec().groups()).containsExactly(A, B);
    assertThatThrownBy(() -> lesson().hours(0).spec()).isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void teacher_is_blocked_by_overlapping_commitments_only() {
    Teacher teacher =
        new Teacher(
            "t",
            "Име",
            "СИТ",
            List.of(
                new BlockedTime(DayOfWeek.FRIDAY, LocalTime.of(9, 0), LocalTime.of(17, 0), "")));
    assertThat(teacher.isBlocked(DayOfWeek.FRIDAY, 1, 2)).isFalse(); // ends 9:00
    assertThat(teacher.isBlocked(DayOfWeek.FRIDAY, 1, 3)).isTrue(); // runs to 10:00
    assertThat(teacher.isBlocked(DayOfWeek.FRIDAY, 11, 2)).isFalse(); // from 17:15
    assertThat(teacher.isBlocked(DayOfWeek.MONDAY, 3, 2)).isFalse();
    assertThat(teacher).hasToString("Име");
    assertThat(
            new BlockedTime(DayOfWeek.FRIDAY, LocalTime.of(19, 30), LocalTime.of(21, 0), "")
                .overlaps(DayOfWeek.FRIDAY, 13, 3))
        .isTrue();
  }

  @Test
  void student_group_identity_and_labels() {
    StudentGroup en = new StudentGroup("Киберсигурност", 2, "ENGLISH", "1", "а");
    assertThat(en.label()).isEqualTo("1а");
    assertThat(en.cohortKey()).isEqualTo("Киберсигурност|2|ENGLISH|1");
    assertThat(en.key()).isEqualTo("Киберсигурност|2|ENGLISH|1|а");
    assertThat(en).hasToString("Киберсигурност 2к. 1а (ENGLISH)");
    assertThat(A).hasToString("Софтуерни и интернет технологии 1к. 1а");
    assertThat(A.compareTo(B)).isNegative();
  }

  @Test
  void rooms_rules_and_run_helpers() {
    assertThat(RoomType.defaultFor(LessonType.LECTURE)).isEqualTo(RoomType.LECTURE_HALL);
    assertThat(RoomType.defaultFor(LessonType.SEMINAR)).isEqualTo(RoomType.SEMINAR_ROOM);
    assertThat(RoomType.defaultFor(LessonType.LAB)).isEqualTo(RoomType.COMPUTER_LAB);
    assertThat(RoomType.defaultFor(LessonType.SPORT)).isEqualTo(RoomType.SPORTS_HALL);
    assertThat(HALL.isShared()).isFalse();
    assertThat(HALL).hasToString("608 Е");
    assertThat(Rule.byId("room-conflict")).contains(Rule.ROOM_CONFLICT);
    assertThat(Rule.byId("nope")).isEmpty();
    assertThat(Rule.STUDENT_GAPS.specRule()).isEqualTo("R13");
    assertThat(Rule.STUDENT_GAPS.defaultLevel()).isEqualTo(Rule.Level.SOFT);
    assertThat(Rule.ROOM_CONFLICT.description()).isNotBlank();
    assertThat(LessonType.LAB.label()).isEqualTo("л.у.");
  }
}
