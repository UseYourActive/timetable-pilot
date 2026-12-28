package bg.tuvarna.timetable.exams.entity;

import org.jspecify.annotations.Nullable;

/**
 * A teacher's wish the exam schedule does not meet, and why (F9, F15).
 *
 * @param teacher the teacher
 * @param kind the kind of the wish
 * @param wish the wish, readable; for preferred times all of the teacher's preferred times
 * @param exam the exam that does not meet it, with its slot; null when the teacher has no exam in
 *     the session
 * @param reason why it was not met
 */
public record IgnoredPreference(
    String teacher, PreferenceKind kind, String wish, @Nullable String exam, String reason) {}
