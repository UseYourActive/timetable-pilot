package bg.tuvarna.timetable.commons.boundary;

import bg.tuvarna.timetable.api.model.Problem;
import bg.tuvarna.timetable.exams.entity.RunNotSolvedException;
import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.exc.InvalidNullException;
import com.fasterxml.jackson.databind.exc.MismatchedInputException;
import com.fasterxml.jackson.databind.exc.ValueInstantiationException;
import io.quarkus.hibernate.validator.runtime.jaxrs.ResteasyReactiveViolationException;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.ElementKind;
import jakarta.validation.Path;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;
import org.jboss.resteasy.reactive.server.ServerExceptionMapper;
import org.jspecify.annotations.Nullable;

/** Maps exceptions to RFC 9457 style problem responses. */
public class ProblemMappers {

  /** The pattern of ClockTime in the contract. */
  private static final String CLOCK_TIME = "^([01][0-9]|2[0-3]):[0-5][0-9]$";

  @ServerExceptionMapper
  public Response notFound(NotFoundException e) {
    return problem(Response.Status.NOT_FOUND, e.getMessage());
  }

  @ServerExceptionMapper
  public Response badRequest(IllegalArgumentException e) {
    return problem(Response.Status.BAD_REQUEST, e.getMessage());
  }

  @ServerExceptionMapper
  public Response conflict(RunNotSolvedException e) {
    return problem(Response.Status.CONFLICT, e.getMessage());
  }

  /**
   * A body that does not fit the contract: the detail names the field, such as session.firstDay.
   */
  @ServerExceptionMapper
  public Response badJson(MismatchedInputException e) {
    return problem(Response.Status.BAD_REQUEST, describe(e));
  }

  @ServerExceptionMapper
  public Response badJson(JsonMappingException e) {
    return problem(Response.Status.BAD_REQUEST, describe(e));
  }

  /**
   * The JSON reader wraps some binding errors, such as an unknown enum value, in a plain 400; those
   * get a problem body naming the field too. Any other web exception keeps its own response.
   */
  @ServerExceptionMapper
  public Response wrapped(WebApplicationException e) {
    if (e.getCause() instanceof JsonMappingException cause) {
      return problem(Response.Status.BAD_REQUEST, describe(cause));
    }
    return e.getResponse();
  }

  /**
   * A request outside the limits of the contract (the generated validation): the reasons in
   * Bulgarian, and the violated fields. Always JSON, also when the operation produces a file. A
   * return value outside its limits is a fault of the server and stays a 500.
   */
  @ServerExceptionMapper
  public Response outOfLimits(ResteasyReactiveViolationException e) {
    if (e.getConstraintViolations().stream().anyMatch(ProblemMappers::ofReturnValue)) {
      throw e;
    }
    Response.Status status = Response.Status.BAD_REQUEST;
    List<Violation> violations =
        e.getConstraintViolations().stream()
            .map(v -> new Violation(v.getPropertyPath().toString(), v.getMessage()))
            .sorted(Comparator.comparing(Violation::field).thenComparing(Violation::message))
            .toList();
    return Response.status(status)
        .type(MediaType.APPLICATION_JSON)
        .entity(
            new OutOfLimits(
                status.getReasonPhrase(), status.getStatusCode(), describe(e), violations))
        .build();
  }

  /** A problem with the violated fields beside the detail; only this answer has them. */
  record OutOfLimits(String title, int status, String detail, List<Violation> violations) {}

  record Violation(String field, String message) {}

  /** "Грешно поле exams[0].students: <reason>", or the reason alone without a path. */
  static String describe(JsonMappingException e) {
    StringBuilder path = new StringBuilder();
    for (JsonMappingException.Reference ref : e.getPath()) {
      if (ref.getFieldName() != null) {
        if (!path.isEmpty()) {
          path.append('.');
        }
        path.append(ref.getFieldName());
      } else if (ref.getIndex() >= 0) {
        path.append('[').append(ref.getIndex()).append(']');
      }
    }
    String reason = reason(e);
    return path.isEmpty() ? reason : "Грешно поле " + path + ": " + reason;
  }

  private static String reason(JsonMappingException e) {
    if (e instanceof InvalidNullException) {
      return "Списъкът съдържа празен елемент (null).";
    }
    // A value that is not in an enum of the contract.
    if (e instanceof ValueInstantiationException value && value.getType().isEnumType()) {
      return "непозволена стойност.";
    }
    if (e instanceof MismatchedInputException
        && e.getOriginalMessage().startsWith("Missing required creator property")) {
      return "липсва задължително поле.";
    }
    return e.getOriginalMessage();
  }

  /** Every limit of the contract that a request breaks, in Bulgarian, sorted by field. */
  private static String describe(ConstraintViolationException e) {
    return e.getConstraintViolations().stream()
        .sorted(
            Comparator.<ConstraintViolation<?>, String>comparing(v -> field(v.getPropertyPath()))
                .thenComparing(ProblemMappers::reason))
        .map(v -> "Грешно поле " + field(v.getPropertyPath()) + ": " + reason(v))
        .collect(Collectors.joining(" "));
  }

  /**
   * The field as the client knows it: a parameter by its name (year), a field of a body without the
   * operation and the body before it (slots[0].hour, [0].name).
   */
  private static String field(Path path) {
    String parameter = "";
    StringBuilder field = new StringBuilder();
    for (Path.Node node : path) {
      if (node.getKind() == ElementKind.METHOD) {
        continue;
      }
      if (node.getKind() == ElementKind.PARAMETER) {
        parameter = node.getName();
        continue;
      }
      if (node.getIndex() != null) {
        field.append('[').append(node.getIndex()).append(']');
      }
      if (node.getKind() == ElementKind.PROPERTY) {
        field.append(field.isEmpty() ? "" : ".").append(node.getName());
      }
    }
    return field.isEmpty() ? parameter : field.toString();
  }

  private static String reason(ConstraintViolation<?> violation) {
    return switch (violation.getConstraintDescriptor().getAnnotation()) {
      case NotNull missing -> "липсва задължително поле.";
      case Min limit -> "стойността трябва да е поне " + limit.value() + ".";
      case Max limit -> "стойността трябва да е най-много " + limit.value() + ".";
      case Size limit -> size(limit, violation.getInvalidValue());
      case Pattern shape when CLOCK_TIME.equals(shape.regexp()) ->
          "стойността не е в очаквания вид (час се пише като 09:00).";
      default -> "непозволена стойност.";
    };
  }

  private static String size(Size limit, Object value) {
    if (value instanceof Collection<?> list) {
      return list.size() < limit.min()
          ? "броят на елементите трябва да е поне " + limit.min() + "."
          : "броят на елементите трябва да е най-много " + limit.max() + ".";
    }
    return value instanceof CharSequence text && text.length() < limit.min()
        ? "броят на знаците трябва да е поне " + limit.min() + "."
        : "текстът може да е най-много " + limit.max() + " знака.";
  }

  /** As in Quarkus: the violated value is what the method returned, not what the request sent. */
  private static boolean ofReturnValue(ConstraintViolation<?> violation) {
    return StreamSupport.stream(violation.getPropertyPath().spliterator(), false)
        .anyMatch(node -> node.getKind() == ElementKind.RETURN_VALUE);
  }

  public static Response problem(Response.Status status, @Nullable String detail) {
    Problem problem =
        new Problem().title(status.getReasonPhrase()).status(status.getStatusCode()).detail(detail);
    return Response.status(status).type(MediaType.APPLICATION_JSON).entity(problem).build();
  }
}
