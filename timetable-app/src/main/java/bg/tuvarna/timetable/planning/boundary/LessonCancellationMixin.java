package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.model.LessonCancellation;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;

/**
 * Leaves {@code reason} out of the answer for a record that applies, and the facts of a class the
 * import no longer has, as the contract says.
 */
@JacksonMixin(LessonCancellation.class)
@JsonInclude(JsonInclude.Include.NON_NULL)
interface LessonCancellationMixin {}
