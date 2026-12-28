package bg.tuvarna.timetable.requests.boundary;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import bg.tuvarna.timetable.requests.entity.RequestNumber;
import io.vertx.ext.web.RoutingContext;
import org.junit.jupiter.api.Test;

/** The route of the request number when another service in the same process ran first. */
class RequestNumberFilterRouteTest {

  @Test
  void a_request_numbered_already_is_passed_on_unchanged() {
    RoutingContext context = mock(RoutingContext.class);
    when(context.get(RequestNumber.MDC_KEY)).thenReturn("first-service-0001");

    RequestNumberFilter.handle(context);

    verify(context).next();
    verify(context, never()).response();
    verify(context, never()).put(RequestNumber.MDC_KEY, "first-service-0001");
  }
}
