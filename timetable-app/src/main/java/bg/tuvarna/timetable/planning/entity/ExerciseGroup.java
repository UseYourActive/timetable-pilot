package bg.tuvarna.timetable.planning.entity;

/**
 * A subgroup that has at least one class other than a lecture in the data. Only these subgroups can
 * meet rule R7 (no day with lectures only); the exercises of the others are taught by departments
 * outside the export.
 *
 * @param group the subgroup
 */
public record ExerciseGroup(StudentGroup group) {}
