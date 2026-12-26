package bg.tuvarna.timetable.students.entity;

import bg.tuvarna.timetable.export.entity.Sheet;
import java.util.List;
import java.util.UUID;

/**
 * A student's own published timetable (ticket #42).
 *
 * @param timetableId the published run the sheets come from
 * @param subgroup the student's subgroup letter
 * @param sheets the group's sheets narrowed to that subgroup
 */
public record StudentSheets(UUID timetableId, String subgroup, List<Sheet> sheets) {

  public StudentSheets {
    sheets = List.copyOf(sheets);
  }
}
