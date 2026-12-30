package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.model.SubstitutionNeed;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;
import org.jspecify.annotations.Nullable;

/** Leaves {@code cancelled} out of the answer for a class that is held, as the contract says. */
@JacksonMixin(SubstitutionNeed.class)
interface SubstitutionNeedMixin {

  @JsonInclude(JsonInclude.Include.NON_NULL)
  @Nullable Boolean getCancelled();
}
