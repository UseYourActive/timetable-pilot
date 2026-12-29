package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.SheetRoom;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;
import org.jspecify.annotations.Nullable;

/** Leaves {@code room} out of the answer for the sheet of a group, as the contract says. */
@JacksonMixin(Sheet.class)
interface SheetMixin {

  @JsonInclude(JsonInclude.Include.NON_NULL)
  @Nullable SheetRoom getRoom();
}
