package bg.tuvarna.timetable.requests.boundary;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import bg.tuvarna.timetable.requests.entity.RequestNumber;
import io.vertx.core.Handler;
import io.vertx.ext.web.Route;
import io.vertx.ext.web.Router;
import io.vertx.ext.web.RoutingContext;
import org.jboss.logging.MDC;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/** The entrance route of the request number, without a running service. */
class RequestNumberFilterRouteTest {

  @AfterEach
  void clearContext() {
    MDC.remove(RequestNumber.MDC_KEY);
  }

  @Test
  void the_route_runs_before_the_routes_of_quarkus() {
    Router router = mock(Router.class);
    Route route = mock(Route.class);
    when(router.route()).thenReturn(route);
    when(route.order(RequestNumberFilter.ORDER)).thenReturn(route);

    new RequestNumberFilter().install(router);

    @SuppressWarnings("unchecked")
    ArgumentCaptor<Handler<RoutingContext>> handler = ArgumentCaptor.forClass(Handler.class);
    verify(route).handler(handler.capture());
    assertThat(handler.getValue()).isNotNull();
    assertThat(RequestNumberFilter.ORDER).isLessThan(0);
  }

  @Test
  void a_safe_number_is_kept_in_the_context_and_returned() {
    RoutingContext context = mock(RoutingContext.class, RETURNS_DEEP_STUBS);
    when(context.get(RequestNumber.MDC_KEY)).thenReturn(null);
    when(context.request().getHeader(RequestNumber.HEADER)).thenReturn("client-0001");

    RequestNumberFilter.handle(context);

    verify(context).put(RequestNumber.MDC_KEY, "client-0001");
    verify(context.response()).putHeader(RequestNumber.HEADER, "client-0001");
    assertThat(RequestNumber.current()).isEqualTo("client-0001");
    verify(context).next();
  }

  @Test
  void an_unsafe_number_is_replaced() {
    RoutingContext context = mock(RoutingContext.class, RETURNS_DEEP_STUBS);
    when(context.get(RequestNumber.MDC_KEY)).thenReturn(null);
    when(context.request().getHeader(RequestNumber.HEADER)).thenReturn("bad\nnumber");

    RequestNumberFilter.handle(context);

    verify(context.response()).putHeader(eq(RequestNumber.HEADER), any(String.class));
    assertThat(RequestNumber.current()).isNotEqualTo("bad\nnumber").hasSize(36);
  }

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
