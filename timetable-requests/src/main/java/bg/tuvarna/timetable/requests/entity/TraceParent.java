package bg.tuvarna.timetable.requests.entity;

import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.SpanKind;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.api.trace.Tracer;
import io.opentelemetry.api.trace.propagation.W3CTraceContextPropagator;
import io.opentelemetry.context.Context;
import io.opentelemetry.context.Scope;
import io.opentelemetry.context.propagation.TextMapGetter;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Supplier;
import org.jspecify.annotations.Nullable;

/**
 * Carries a trace (ticket #315) where HTTP headers cannot: from a request to the solver's threads
 * and through the outbox event to the export service. The trace is kept as a W3C {@code
 * traceparent} ({@code 00-<trace id>-<span id>-<flags>}), the same text the header of that name
 * carries; it holds no data of the request. With tracing off every span is invalid, so {@link
 * #current()} is null and {@link #within} only runs the step.
 */
public final class TraceParent {

  /** The longest {@code traceparent} of version 00: 2 + 1 + 32 + 1 + 16 + 1 + 2 characters. */
  public static final int MAX_LENGTH = 55;

  private static final String KEY = "traceparent";

  private static final TextMapGetter<Map<String, String>> GETTER =
      new TextMapGetter<>() {
        @Override
        public Iterable<String> keys(Map<String, String> carrier) {
          return carrier.keySet();
        }

        @Override
        public @Nullable String get(@Nullable Map<String, String> carrier, String key) {
          return carrier == null ? null : carrier.get(key);
        }
      };

  private TraceParent() {}

  /** The {@code traceparent} of the current span, null when there is none (tracing off). */
  public static @Nullable String current() {
    return of(Context.current());
  }

  /** The {@code traceparent} of the span in a context, null when it has none. */
  public static @Nullable String of(Context context) {
    if (!Span.fromContext(context).getSpanContext().isValid()) {
      return null;
    }
    Map<String, String> carrier = new HashMap<>();
    W3CTraceContextPropagator.getInstance().inject(context, carrier, Map::put);
    return carrier.get(KEY);
  }

  /** The context of a stored {@code traceparent}; the root context for null or a broken one. */
  public static Context parse(@Nullable String traceparent) {
    if (traceparent == null) {
      return Context.root();
    }
    return W3CTraceContextPropagator.getInstance()
        .extract(Context.root(), Map.of(KEY, traceparent), GETTER);
  }

  /** Runs a step in a new span, a child of the span of a stored {@code traceparent}. */
  public static <T> T within(
      Tracer tracer, @Nullable String traceparent, String name, SpanKind kind, Supplier<T> step) {
    return within(tracer, parse(traceparent), name, kind, step);
  }

  /**
   * Runs a step in a new span, a child of the span in {@code parent}; the database calls and HTTP
   * calls of the step become its children. A failure is recorded on the span and thrown on.
   */
  public static <T> T within(
      Tracer tracer, Context parent, String name, SpanKind kind, Supplier<T> step) {
    Span span = tracer.spanBuilder(name).setParent(parent).setSpanKind(kind).startSpan();
    try (Scope ignored = span.makeCurrent()) {
      return step.get();
    } catch (RuntimeException | Error e) {
      span.recordException(e);
      span.setStatus(StatusCode.ERROR);
      throw e;
    } finally {
      span.end();
    }
  }

  /** Runs a step without a result in a new span, a child of the span in {@code parent}. */
  public static void within(
      Tracer tracer, Context parent, String name, SpanKind kind, Runnable step) {
    within(
        tracer,
        parent,
        name,
        kind,
        () -> {
          step.run();
          return null;
        });
  }

  /**
   * Runs a step of another thread (a solver run) in the context it was started with: its database
   * calls and the outbox event it writes belong to the trace of the request that started the run.
   */
  public static void within(Context context, Runnable step) {
    try (Scope ignored = context.makeCurrent()) {
      step.run();
    }
  }
}
