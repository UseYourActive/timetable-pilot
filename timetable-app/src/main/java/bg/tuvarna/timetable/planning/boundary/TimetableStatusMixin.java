package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.model.TimetableStatus;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Leaves {@code replacedTimetableId} out for a timetable that replaced none (#894). */
@JacksonMixin(TimetableStatus.class)
interface TimetableStatusMixin {

  @JsonInclude(JsonInclude.Include.NON_NULL)
  @Nullable UUID getReplacedTimetableId();
}
