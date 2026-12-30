package bg.tuvarna.timetable.planning.entity;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * The record that one weekly class is not held on one date (F2). It belongs to the dataset, so
 * every timetable of the dataset has it; whether it applies to one of them depends on where that
 * timetable has the class.
 *
 * @param id id
 * @param datasetId the import the class comes from
 * @param lessonId the class
 * @param date the date on which it is not held
 * @param startHour the first academic hour of the class when it was recorded
 * @param createdAt when it was recorded
 * @param createdBy who recorded it
 */
public record LessonCancellation(
    UUID id,
    UUID datasetId,
    String lessonId,
    LocalDate date,
    int startHour,
    OffsetDateTime createdAt,
    String createdBy) {}
