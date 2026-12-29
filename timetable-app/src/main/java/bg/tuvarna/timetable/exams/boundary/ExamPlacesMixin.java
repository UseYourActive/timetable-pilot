package bg.tuvarna.timetable.exams.boundary;

import bg.tuvarna.timetable.api.model.ExamPlaces;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;

/** Leaves the refusals out of the answer when nothing is agreed, as the contract says. */
@JacksonMixin(ExamPlaces.class)
@JsonInclude(JsonInclude.Include.NON_NULL)
interface ExamPlacesMixin {}
