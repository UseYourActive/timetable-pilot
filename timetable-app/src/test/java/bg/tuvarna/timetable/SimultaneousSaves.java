package bg.tuvarna.timetable;

import static org.assertj.core.api.Assertions.assertThat;

import io.restassured.response.Response;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/** Sends two saves from two threads that start together (#536). */
public final class SimultaneousSaves {

  /** How many pairs a test sends: one pair alone may miss the overlap. */
  public static final int PAIRS = 20;

  private SimultaneousSaves() {}

  /** Sends both saves at once and expects 200 from each. */
  public static void bothAnswer200(Callable<Response> first, Callable<Response> second)
      throws Exception {
    for (Response response : answers(first, second)) {
      assertThat(response.statusCode()).as(response.asString()).isEqualTo(200);
    }
  }

  /** Sends both saves at once and returns their answers. */
  public static List<Response> answers(Callable<Response> first, Callable<Response> second)
      throws Exception {
    CyclicBarrier start = new CyclicBarrier(2);
    try (ExecutorService threads = Executors.newFixedThreadPool(2)) {
      List<Future<Response>> answers =
          List.of(
              threads.submit(() -> together(start, first)),
              threads.submit(() -> together(start, second)));
      return List.of(
          answers.get(0).get(30, TimeUnit.SECONDS), answers.get(1).get(30, TimeUnit.SECONDS));
    }
  }

  private static Response together(CyclicBarrier start, Callable<Response> save) throws Exception {
    start.await(10, TimeUnit.SECONDS);
    return save.call();
  }
}
