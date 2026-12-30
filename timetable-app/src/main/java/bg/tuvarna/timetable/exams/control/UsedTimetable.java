package bg.tuvarna.timetable.exams.control;

import bg.tuvarna.timetable.exams.entity.ExamSchedule;
import bg.tuvarna.timetable.exams.entity.UncheckedExaminer;
import bg.tuvarna.timetable.exams.entity.WeeklyCheck;
import bg.tuvarna.timetable.exams.entity.WeeklyCheck.State;
import bg.tuvarna.timetable.exams.entity.WeeklyClass;
import bg.tuvarna.timetable.planning.entity.LessonType;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * What one exam run used of the weekly timetable, stored with the run as JSON: a later change of
 * the timetable or of the term start must not change the score of the exam schedule.
 *
 * @param timetable the weekly timetable; empty when none was published
 * @param classes its classes on the exam days, each once
 * @param uncheckedExaminers the examiners who are no teacher of it, or may be several, by name
 */
record UsedTimetable(
    WeeklyCheck.@Nullable Source timetable,
    List<HeldClass> classes,
    List<UncheckedExaminer> uncheckedExaminers) {

  UsedTimetable {
    classes = List.copyOf(classes);
    uncheckedExaminers = List.copyOf(uncheckedExaminers);
  }

  /** One class of the weekly timetable with all the exam days it is held on. */
  record HeldClass(
      String lessonId,
      List<LocalDate> dates,
      LocalTime start,
      LocalTime end,
      String roomId,
      String discipline,
      LessonType type,
      String teacher,
      List<String> examiners) {

    private static HeldClass of(List<WeeklyClass> days) {
      WeeklyClass first = days.getFirst();
      return new HeldClass(
          first.lessonId(),
          days.stream().map(WeeklyClass::date).toList(),
          first.start(),
          first.end(),
          first.roomId(),
          first.discipline(),
          first.type(),
          first.teacher(),
          first.examiners());
    }

    private WeeklyClass on(LocalDate date) {
      return new WeeklyClass(
          lessonId, date, start, end, roomId, discipline, type, teacher, examiners);
    }
  }

  /** No weekly timetable was published. */
  static UsedTimetable none() {
    return new UsedTimetable(null, List.of(), List.of());
  }

  /** The part of a published timetable that matters for this exam problem. */
  static UsedTimetable of(PublishedTimetables.Published published, ExamSchedule problem) {
    WeeklyClasses weekly =
        WeeklyClasses.of(published.timetable(), published.termStart(), problem);
    Map<String, List<WeeklyClass>> days =
        weekly.classes().stream()
            .collect(
                Collectors.groupingBy(
                    WeeklyClass::lessonId, LinkedHashMap::new, Collectors.toList()));
    return new UsedTimetable(
        published.source(),
        days.values().stream().map(HeldClass::of).toList(),
        weekly.unchecked().stream()
            .sorted(Comparator.comparing(UncheckedExaminer::name))
            .toList());
  }

  /** The facts of the exam solver: one per class and exam day. */
  List<WeeklyClass> weeklyClasses() {
    return classes.stream()
        .flatMap(held -> held.dates().stream().map(held::on))
        .sorted(Comparator.comparing(WeeklyClass::date))
        .toList();
  }

  /** What staff read about it. */
  WeeklyCheck check() {
    if (timetable == null) {
      return new WeeklyCheck(State.NO_TIMETABLE, null, 0, List.of());
    }
    return classes.isEmpty()
        ? new WeeklyCheck(State.NO_CLASSES, timetable, 0, List.of())
        : new WeeklyCheck(State.CHECKED, timetable, classes.size(), uncheckedExaminers);
  }
}
