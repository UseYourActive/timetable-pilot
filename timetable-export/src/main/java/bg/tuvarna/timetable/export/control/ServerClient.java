package bg.tuvarna.timetable.export.control;

import bg.tuvarna.timetable.api.model.ExamScheduleStatus;
import bg.tuvarna.timetable.api.model.ExamSessionSummary;
import bg.tuvarna.timetable.api.model.ScheduledExam;
import bg.tuvarna.timetable.api.model.Settings;
import bg.tuvarna.timetable.api.model.Sheet;
import bg.tuvarna.timetable.api.model.TimeGrid;
import bg.tuvarna.timetable.requests.control.RequestNumberClientFilter;
import io.quarkus.oidc.client.filter.OidcClientFilter;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;
import java.util.UUID;
import org.eclipse.microprofile.rest.client.annotation.RegisterProvider;
import org.eclipse.microprofile.rest.client.inject.RegisterRestClient;

/**
 * The parts of the server's contract the exporters read (ADR 0009); the server never calls this
 * service. The sheets of a draft are for staff only (#26): every call carries a token of the
 * service account of the Keycloak client {@code timetable-export}, which has the realm role {@code
 * staff}, and the request number of the outbox event it works on (#314).
 */
@RegisterRestClient(configKey = "server")
@OidcClientFilter
@RegisterProvider(RequestNumberClientFilter.class)
@Path("/api")
@Produces(MediaType.APPLICATION_JSON)
public interface ServerClient {

  /** All sheets of a timetable, unfiltered ({@code listSheets}). */
  @GET
  @Path("/timetables/{timetableId}/sheets")
  List<Sheet> sheets(@PathParam("timetableId") UUID timetableId);

  /** The time grid ({@code getTimeGrid}). */
  @GET
  @Path("/time-grid")
  TimeGrid timeGrid();

  /** The settings, for the first teaching day ({@code getSettings}). */
  @GET
  @Path("/settings")
  Settings settings();

  /** One exam run, for its session ({@code getExamSchedule}). */
  @GET
  @Path("/exam-schedules/{examScheduleId}")
  ExamScheduleStatus examSchedule(@PathParam("examScheduleId") UUID examScheduleId);

  /** The exams of an exam run, placed or not ({@code listScheduledExams}). */
  @GET
  @Path("/exam-schedules/{examScheduleId}/exams")
  List<ScheduledExam> scheduledExams(@PathParam("examScheduleId") UUID examScheduleId);

  /** The imported exam sessions, for kind and study form ({@code listExamSessions}). */
  @GET
  @Path("/exam-sessions")
  List<ExamSessionSummary> examSessions();
}
