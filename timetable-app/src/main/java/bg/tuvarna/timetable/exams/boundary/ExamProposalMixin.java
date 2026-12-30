package bg.tuvarna.timetable.exams.boundary;

import bg.tuvarna.timetable.api.model.ExamGroupInput;
import bg.tuvarna.timetable.api.model.ExamInput;
import bg.tuvarna.timetable.api.model.ExamProposal;
import com.fasterxml.jackson.annotation.JsonInclude;
import io.quarkus.jackson.JacksonMixin;

/** Leaves the fields without a value out of a proposal, so the defaults of the import apply. */
@JacksonMixin({ExamProposal.class, ExamInput.class, ExamGroupInput.class})
@JsonInclude(JsonInclude.Include.NON_NULL)
interface ExamProposalMixin {}
