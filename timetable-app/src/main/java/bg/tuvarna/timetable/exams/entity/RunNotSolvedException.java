package bg.tuvarna.timetable.exams.entity;

import bg.tuvarna.timetable.planning.entity.RunStatus;

/** A question that only a solved exam schedule can answer (HTTP 409). */
public class RunNotSolvedException extends RuntimeException {

  private static final long serialVersionUID = 1L;

  public RunNotSolvedException(RunStatus status) {
    super(
        "Пренебрегнатите желания са известни само за готов изпитен график: "
            + (status == RunStatus.SOLVING
                ? "този още се изчислява"
                : "изчисляването на този е неуспешно"));
  }
}
