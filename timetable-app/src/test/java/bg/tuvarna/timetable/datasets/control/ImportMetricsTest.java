package bg.tuvarna.timetable.datasets.control;

import static org.assertj.core.api.Assertions.assertThat;

import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

class ImportMetricsTest {

  private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
  private final ImportMetrics metrics = new ImportMetrics(registry);

  private double imports(String outcome) {
    var counter = registry.find("timetable.import").tag("outcome", outcome).counter();
    return counter == null ? 0 : counter.count();
  }

  private Timer duration(String outcome) {
    return registry.find("timetable.import.duration").tag("outcome", outcome).timer();
  }

  @Test
  void anAcceptedImportIsCountedTimedAndItsRejectedRowsAdded() {
    metrics.accepted(Duration.ofMillis(250), 3);
    metrics.accepted(Duration.ofMillis(750), 2);

    assertThat(imports("accepted")).isEqualTo(2);
    assertThat(imports("rejected")).isZero();
    assertThat(duration("accepted").count()).isEqualTo(2);
    assertThat(duration("accepted").totalTime(TimeUnit.MILLISECONDS)).isEqualTo(1000);
    assertThat(registry.find("timetable.import.rejected.rows").counter().count()).isEqualTo(5);
  }

  @Test
  void aRejectedDocumentIsCountedAndTimed() {
    metrics.rejected(Duration.ofMillis(40));

    assertThat(imports("rejected")).isEqualTo(1);
    assertThat(imports("accepted")).isZero();
    assertThat(duration("rejected").count()).isEqualTo(1);
    assertThat(duration("rejected").totalTime(TimeUnit.MILLISECONDS)).isEqualTo(40);
    assertThat(registry.find("timetable.import.rejected.rows").counter()).isNull();
  }
}
