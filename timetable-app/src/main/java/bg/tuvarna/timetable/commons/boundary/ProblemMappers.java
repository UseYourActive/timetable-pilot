package bg.tuvarna.timetable.commons.boundary;

import bg.tuvarna.timetable.api.model.Problem;
import bg.tuvarna.timetable.exams.entity.RunNotSolvedException;
import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.exc.InvalidNullException;
import com.fasterxml.jackson.databind.exc.MismatchedInputException;
import com.fasterxml.jackson.databind.exc.ValueInstantiationException;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.stream.Collectors;
import org.jboss.resteasy.reactive.server.ServerExceptionMapper;
import org.jspecify.annotations.Nullable;

/** Maps exceptions to RFC 9457 style problem responses. */
public class ProblemMappers {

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

  /** Every limit of the contract that a request breaks, in Bulgarian. */
  public static String describe(ConstraintViolationException e) {
    return e.getConstraintViolations().stream()
        .map(ProblemMappers::describe)
        .sorted()
        .collect(Collectors.joining(" "));
  }

  private static String describe(ConstraintViolation<?> violation) {
    String path = violation.getPropertyPath().toString();
    String reason =
        switch (violation.getConstraintDescriptor().getAnnotation()) {
          case NotNull missing -> "липсва задължително поле.";
          case Min limit -> "стойността трябва да е поне " + limit.value() + ".";
          case Max limit -> "стойността трябва да е най-много " + limit.value() + ".";
          case Size limit -> "текстът може да е най-много " + limit.max() + " знака.";
          case Pattern shape -> "стойността не е в очаквания вид (час се пише като 09:00).";
          default -> violation.getMessage();
        };
    return "Грешно поле " + path.substring(path.lastIndexOf('.') + 1) + ": " + reason;
  }

  public static Response problem(Response.Status status, @Nullable String detail) {
    Problem problem =
        new Problem().title(status.getReasonPhrase()).status(status.getStatusCode()).detail(detail);
    return Response.status(status).type(MediaType.APPLICATION_JSON).entity(problem).build();
  }
}
