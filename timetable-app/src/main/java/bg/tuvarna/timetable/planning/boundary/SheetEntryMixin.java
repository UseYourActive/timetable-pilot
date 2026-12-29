package bg.tuvarna.timetable.planning.boundary;

import bg.tuvarna.timetable.api.model.SheetEntry;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;
import org.jspecify.annotations.Nullable;

/**
 * Leaves {@code pinned} out of the answer for a class that is not pinned and {@code groups} out on
 * the sheet of a group, as the contract says.
 */
@JacksonMixin(SheetEntry.class)
interface SheetEntryMixin {

  @JsonInclude(JsonInclude.Include.NON_NULL)
  @Nullable Boolean getPinned();

  @JsonInclude(JsonInclude.Include.NON_NULL)
  @Nullable String getGroups();
}
