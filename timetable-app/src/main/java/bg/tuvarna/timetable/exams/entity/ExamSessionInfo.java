package bg.tuvarna.timetable.exams.entity;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One imported exam session document.
 *
 * @param id id
 * @param name display name
 * @param importedAt when it was imported
 * @param kind regular or resit session
 * @param studyForm full-time or part-time
 * @param firstDay first exam day
 * @param lastDay last exam day
 * @param exams exams to plan
 * @param academicYear the year it starts in, 2026 for 2026/2027; null when the document names none
 * @param semester the semester it follows; null when the document names none or an unknown one
 */
public record ExamSessionInfo(
    UUID id,
    String name,
    OffsetDateTime importedAt,
    ExamKind kind,
    StudyForm studyForm,
    LocalDate firstDay,
    LocalDate lastDay,
    int exams,
    @Nullable Integer academicYear,
    @Nullable Semester semester) {}
