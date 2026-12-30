package bg.tuvarna.timetable.exams.boundary;

import bg.tuvarna.timetable.api.model.ExamWeeklyCheck;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;

/** Leaves the timetable out of the answer when there is none, as the contract says. */
@JacksonMixin(ExamWeeklyCheck.class)
@JsonInclude(JsonInclude.Include.NON_NULL)
interface ExamWeeklyCheckMixin {}
