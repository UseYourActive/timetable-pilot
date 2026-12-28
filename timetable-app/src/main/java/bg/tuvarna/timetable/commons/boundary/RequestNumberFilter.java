package bg.tuvarna.timetable.commons.boundary;

import bg.tuvarna.timetable.commons.entity.RequestNumber;
import io.vertx.ext.web.Router;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import org.jboss.logging.MDC;

/**
 * Gives every request a number at the entrance (ticket #314): a safe {@link RequestNumber#HEADER}
 * of the caller is kept, any other value is replaced. The number goes into the log context and
 * back to the caller in the same header, also on every error answer (401, 403, 404, 500), because
 * this route runs before authentication and JAX-RS.
 */
@ApplicationScoped
public class RequestNumberFilter {

  /** Before the routes of Quarkus itself (CORS, authentication, JAX-RS). */
  static final int ORDER = Integer.MIN_VALUE + 100;

  void install(@Observes Router router) {
    router.route().order(ORDER).handler(RequestNumberFilter::handle);
  }

  static void handle(RoutingContext context) {
    if (context.get(RequestNumber.MDC_KEY) != null) {
      // Two services in one process (timetable-it): the first one numbered the request.
      context.next();
      return;
    }
    String number = RequestNumber.of(context.request().getHeader(RequestNumber.HEADER));
    context.put(RequestNumber.MDC_KEY, number);
    MDC.put(RequestNumber.MDC_KEY, number);
    context.response().putHeader(RequestNumber.HEADER, number);
    context.next();
  }
}
