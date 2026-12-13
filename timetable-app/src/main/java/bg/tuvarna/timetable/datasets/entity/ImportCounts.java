package bg.tuvarna.timetable.datasets.entity;

/**
 * Sizes of an imported export.
 *
 * @param teachers teachers
 * @param perfokartas perfokartas
 * @param rows rows in all perfokartas
 * @param fullTimeRows full-time rows
 * @param partTimeRows part-time rows (planned in slice 2)
 * @param lessons weekly classes to place
 * @param courseProjects course project rows
 * @param memberships additional memberships (fixed commitments)
 */
public record ImportCounts(
    int teachers,
    int perfokartas,
    int rows,
    int fullTimeRows,
    int partTimeRows,
    int lessons,
    int courseProjects,
    int memberships) {}
