package bg.tuvarna.timetable.exams.boundary;

import bg.tuvarna.timetable.api.model.IgnoredWish;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;

/** Leaves {@code exam} out of the answer when the teacher has no exam, as the contract says. */
@JacksonMixin(IgnoredWish.class)
@JsonInclude(JsonInclude.Include.NON_NULL)
interface IgnoredWishMixin {}
