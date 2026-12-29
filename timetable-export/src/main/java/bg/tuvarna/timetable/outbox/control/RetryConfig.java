package bg.tuvarna.timetable.outbox.control;

import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;
import java.time.Duration;

/** When a failed export is tried again, and when it is given up (ticket #541). */
@ConfigMapping(prefix = "timetable.export.retry")
public interface RetryConfig {

  /** The highest number of tries of one event, the first one included. */
  @WithDefault("10")
  int maxTries();

  /** The wait after the first failed try; it doubles with every further one. */
  @WithDefault("10s")
  Duration firstWait();

  /** The longest wait between two tries. */
  @WithDefault("1h")
  Duration maxWait();
}
