package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.StudentsApi;
import bg.tuvarna.timetable.api.model.StudentImport;
import bg.tuvarna.timetable.api.model.StudentTimetable;
import bg.tuvarna.timetable.commons.boundary.ProblemMappers;
import bg.tuvarna.timetable.students.control.LookupLimiter;
import bg.tuvarna.timetable.students.control.StudentTimetables;
import bg.tuvarna.timetable.students.entity.Student;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.core.net.SocketAddress;
import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import java.util.List;
import java.util.UUID;

/**
 * The list of faculty numbers and a student's own published timetable (F10, ticket #42). Every
 * failed lookup gets the same answer, whatever the reason, and every lookup counts against the
 * limit of its client address. The lookup is public, the import is for staff (Q004).
 */
public class StudentsResource implements StudentsApi {

  static final String NOT_FOUND = "Няма публикуван разпис за този факултетен номер";

  private final StudentTimetables students;
  private final LookupLimiter limiter;
  private final HttpServerRequest request;

  public StudentsResource(
      StudentTimetables students, LookupLimiter limiter, HttpServerRequest request) {
    this.students = students;
    this.limiter = limiter;
    this.request = request;
  }

  @Override
  @RolesAllowed({STAFF, ADMIN})
  public StudentImport importStudents(UUID datasetId, String body) {
    List<Student> list =
        students
            .importList(datasetId, body)
            .orElseThrow(() -> new NotFoundException("Няма импорт " + datasetId));
    return new StudentImport()
        .students(list.size())
        .groups((int) list.stream().map(Student::groupKey).distinct().count());
  }

  @Override
  @PermitAll
  public StudentTimetable getStudentTimetable(String facultyNumber) {
    long retryAfter = limiter.acquire(client());
    if (retryAfter > 0) {
      throw new WebApplicationException(
          Response.fromResponse(
                  ProblemMappers.problem(
                      Response.Status.TOO_MANY_REQUESTS,
                      "Твърде много търсения от този адрес; опитайте отново по-късно"))
              .header("Retry-After", retryAfter)
              .build());
    }
    return students
        .lookup(facultyNumber)
        .map(found ->
            new StudentTimetable()
                .timetableId(found.timetableId())
                .subgroup(found.subgroup())
                .sheets(found.sheets().stream().map(TimetablesResource::sheet).toList()))
        .orElseThrow(() -> new NotFoundException(NOT_FOUND));
  }

  private String client() {
    SocketAddress remote = request.remoteAddress();
    return remote == null ? "unknown" : remote.hostAddress();
  }
}
