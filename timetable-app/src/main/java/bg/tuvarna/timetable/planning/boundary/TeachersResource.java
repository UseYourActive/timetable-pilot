package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.TeachersApi;
import bg.tuvarna.timetable.api.model.AvailabilitySlot;
import bg.tuvarna.timetable.api.model.TeacherAvailability;
import bg.tuvarna.timetable.api.model.TeacherCommitmentDecision;
import bg.tuvarna.timetable.api.model.TeacherWeeklyCommitments;
import bg.tuvarna.timetable.api.model.Weekday;
import bg.tuvarna.timetable.api.model.WeeklyCommitment;
import bg.tuvarna.timetable.commons.boundary.ProblemMappers;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.planning.control.AvailabilityStore;
import bg.tuvarna.timetable.planning.control.TeacherCommitments;
import bg.tuvarna.timetable.planning.entity.Availability;
import bg.tuvarna.timetable.planning.entity.LiftedCommitment;
import bg.tuvarna.timetable.planning.entity.Teacher;
import jakarta.annotation.security.RolesAllowed;
import jakarta.validation.ConstraintViolationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.jboss.resteasy.reactive.server.ServerExceptionMapper;

/** When teachers cannot or would like to teach (F6), entered by staff. */
@RolesAllowed({STAFF, ADMIN})
public class TeachersResource implements TeachersApi {

  private final AvailabilityStore store;
  private final DatasetService datasets;
  private final TeacherCommitments commitments;

  public TeachersResource(
      AvailabilityStore store, DatasetService datasets, TeacherCommitments commitments) {
    this.store = store;
    this.datasets = datasets;
    this.commitments = commitments;
  }

  @Override
  public List<TeacherAvailability> listTeacherAvailability() {
    Map<String, List<bg.tuvarna.timetable.planning.entity.AvailabilitySlot>> byName =
        new TreeMap<>();
    datasets
        .newest()
        .ifPresent(result ->
            result.teachers().stream()
                .map(Teacher::name)
                .forEach(name -> byName.put(name, List.of())));
    byName.putAll(store.all());
    return byName.entrySet().stream().map(e -> dto(e.getKey(), e.getValue())).toList();
  }

  @Override
  public TeacherAvailability updateTeacherAvailability(TeacherAvailability body) {
    List<bg.tuvarna.timetable.planning.entity.AvailabilitySlot> slots =
        body.getSlots().stream()
            .map(slot ->
                new bg.tuvarna.timetable.planning.entity.AvailabilitySlot(
                    DayOfWeek.valueOf(slot.getDay().value()),
                    slot.getHour(),
                    Availability.valueOf(slot.getKind().value())))
            .toList();
    String name = body.getTeacher().trim();
    return dto(name, store.replace(name, slots));
  }

  @Override
  public List<TeacherWeeklyCommitments> listTeacherCommitments() {
    return commitments.all().entrySet().stream()
        .map(e ->
            new TeacherWeeklyCommitments()
                .teacher(e.getKey())
                .commitments(e.getValue().stream().map(TeachersResource::dto).toList()))
        .toList();
  }

  @Override
  public WeeklyCommitment updateTeacherCommitment(TeacherCommitmentDecision body) {
    LiftedCommitment wanted =
        new LiftedCommitment(
            body.getTeacher(),
            DayOfWeek.valueOf(body.getDay().name()),
            LocalTime.parse(body.getFrom()),
            LocalTime.parse(body.getTo()));
    return dto(commitments.decide(wanted, body.getLifted()));
  }

  /** A body outside the limits of the contract: the reason in Bulgarian, and the fields. */
  private record Refused(String title, int status, String detail, List<Field> violations) {}

  private record Field(String field, String message) {}

  /** The limits of the contract are checked before the method; the reason is shown. */
  @ServerExceptionMapper
  public Response outOfLimits(ConstraintViolationException e) {
    Response.Status status = Response.Status.BAD_REQUEST;
    List<Field> fields =
        e.getConstraintViolations().stream()
            .map(v -> new Field(v.getPropertyPath().toString(), v.getMessage()))
            .toList();
    return Response.status(status)
        .type(MediaType.APPLICATION_JSON)
        .entity(
            new Refused(
                status.getReasonPhrase(),
                status.getStatusCode(),
                ProblemMappers.describe(e),
                fields))
        .build();
  }

  private static WeeklyCommitment dto(TeacherCommitments.Decided decided) {
    var commitment = decided.commitment();
    return new WeeklyCommitment()
        .day(Weekday.fromValue(commitment.day().name()))
        .from(commitment.from().toString())
        .to(commitment.to().toString())
        .kind(commitment.kind())
        .notes(commitment.notes())
        .liftable(commitment.liftable())
        .lifted(decided.lifted());
  }

  private static TeacherAvailability dto(
      String name, List<bg.tuvarna.timetable.planning.entity.AvailabilitySlot> slots) {
    return new TeacherAvailability()
        .teacher(name)
        .slots(
            slots.stream()
                .map(slot ->
                    new AvailabilitySlot()
                        .day(AvailabilitySlot.DayEnum.fromValue(slot.day().name()))
                        .hour(slot.hour())
                        .kind(AvailabilitySlot.KindEnum.fromValue(slot.kind().name())))
                .toList());
  }
}
