package bg.tuvarna.timetable.exams.boundary;

import bg.tuvarna.timetable.api.model.ExamScheduleStatus;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/** Leaves the source and the moved exams out of the answer for a run without them (#951). */
@JacksonMixin(ExamScheduleStatus.class)
interface ExamScheduleStatusMixin {

  @JsonInclude(JsonInclude.Include.NON_NULL)
  @Nullable UUID getSourceExamScheduleId();

  @JsonInclude(JsonInclude.Include.NON_NULL)
  @Nullable Integer getMoved();
}
