package bg.tuvarna.timetable.planning.entity;

/**
 * Input that no timetable can satisfy, found before solving.
 *
 * @param rule the rule that cannot be met, such as "R6"
 * @param message what is wrong, in Bulgarian, starting with the rule
 */
public record FeasibilityFinding(String rule, String message) {}
