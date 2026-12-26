package bg.tuvarna.timetable.exams.entity;

import java.time.LocalDate;
import java.time.LocalTime;

/**
 * Where the solver put one exam; the stored form of an exam schedule (ADR 0003).
 *
 * @param examId the exam
 * @param date exam day
 * @param start start time
 * @param roomId room
 */
public record ExamPlacement(String examId, LocalDate date, LocalTime start, String roomId) {}
