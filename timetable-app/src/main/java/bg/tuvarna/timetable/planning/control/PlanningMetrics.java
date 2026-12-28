package bg.tuvarna.timetable.planning.control;

import ai.timefold.solver.core.api.score.Score;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import jakarta.enterprise.context.ApplicationScoped;
import java.time.Duration;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.jspecify.annotations.Nullable;

/**
 * The numbers of the planning runs of both solvers (#312, table in
 * docs/architecture/08-concepts.md): runs by event, their duration and the score of the last
 * finished run per level. Labels take only the fixed values of {@link Kind}, the event, the outcome
 * and the score level, never a run id.
 */
@ApplicationScoped
public class PlanningMetrics {

  /** What a run plans; the value of the label {@code kind}. */
  public enum Kind {
    TIMETABLE,
    EXAMS;

    String label() {
      return name().toLowerCase(Locale.ROOT);
    }
  }

  static final String RUNS = "timetable.planning.runs";
  static final String DURATION = "timetable.planning.duration";
  static final String SCORE = "timetable.planning.score";
  private static final String[] LEVELS3 = {"hard", "medium", "soft"};
  private static final String[] LEVELS2 = {"hard", "soft"};

  private final MeterRegistry registry;
  private final Map<UUID, Long> startedAt = new ConcurrentHashMap<>();
  private final Map<String, AtomicLong> scores = new ConcurrentHashMap<>();
  private final Set<UUID> stopping = ConcurrentHashMap.newKeySet();

  public PlanningMetrics(MeterRegistry registry) {
    this.registry = registry;
  }

  /** Numbers that go nowhere, for tests and tools outside Quarkus. */
  public static PlanningMetrics unregistered() {
    return new PlanningMetrics(new SimpleMeterRegistry());
  }

  /** A run was started. */
  public void started(Kind kind, UUID run) {
    startedAt.put(run, System.nanoTime());
    count(kind, "started");
  }

  /**
   * A run was asked to stop early; it still finishes with its best result. A run asked again before
   * it has ended counts once.
   */
  public void stopped(Kind kind, UUID run) {
    if (stopping.add(run)) {
      count(kind, "stopped");
    }
  }

  /** A run ended with a result. */
  public void finished(Kind kind, UUID run, @Nullable Score<?> score) {
    count(kind, "finished");
    time(kind, run, "finished");
    stopping.remove(run);
    if (score != null) {
      Number[] numbers = score.toLevelNumbers();
      String[] levels = numbers.length == 3 ? LEVELS3 : LEVELS2;
      for (int i = 0; i < Math.min(numbers.length, levels.length); i++) {
        score(kind, levels[i]).set(numbers[i].longValue());
      }
    }
  }

  /** A run ended with an error. */
  public void failed(Kind kind, UUID run) {
    count(kind, "failed");
    time(kind, run, "failed");
    stopping.remove(run);
  }

  private void count(Kind kind, String event) {
    Counter.builder(RUNS)
        .description("Planning runs by event")
        .tag("kind", kind.label())
        .tag("event", event)
        .register(registry)
        .increment();
  }

  /** The time since the start; a run started before a restart has none. */
  private void time(Kind kind, UUID run, String outcome) {
    Long start = startedAt.remove(run);
    if (start == null) {
      return;
    }
    Timer.builder(DURATION)
        .description("Duration of a planning run from start to its end")
        .tag("kind", kind.label())
        .tag("outcome", outcome)
        .register(registry)
        .record(Duration.ofNanos(System.nanoTime() - start));
  }

  private AtomicLong score(Kind kind, String level) {
    return scores.computeIfAbsent(
        kind.label() + "/" + level,
        key -> {
          AtomicLong value = new AtomicLong();
          Gauge.builder(SCORE, value, AtomicLong::doubleValue)
              .description("Score of the last finished run per level (0 is best, below is worse)")
              .tag("kind", kind.label())
              .tag("level", level)
              .register(registry);
          return value;
        });
  }
}
