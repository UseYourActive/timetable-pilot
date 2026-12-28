package bg.tuvarna.timetable.session.boundary;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

/**
 * A real Keycloak for the component tests: the image of compose.yaml, the production realm
 * (keycloak/realm) and the development users (keycloak/dev). The secret of the client
 * timetable-auth is generated at import and read back through the master realm, like an operator
 * would copy it. Two users without roles are added for the tests.
 */
public class KeycloakResource implements QuarkusTestResourceLifecycleManager {

  static final String IMAGE = "quay.io/keycloak/keycloak:26.8.4";
  static final String PLAIN_USER = "plain.test";
  static final String PLAIN_PASSWORD = "plain-test-password";

  /**
   * Target of the wrong-password tests, so their failures never touch the users that other tests
   * log in with. Keycloak's own brute-force detection is off in the realm (ticket 352); the limit
   * of timetable-auth is the only one.
   */
  static final String GUESSED_USER = "guessed.test";

  static final String GUESSED_PASSWORD = "guessed-test-password";
  private static final String MASTER_ADMIN = "admin";
  private static final String MASTER_PASSWORD = "admin";

  private final HttpClient http = HttpClient.newHttpClient();
  private final ObjectMapper mapper = new ObjectMapper();
  private GenericContainer<?> keycloak;

  @Override
  @SuppressWarnings("resource")
  public Map<String, String> start() {
    Path root = Path.of("..").toAbsolutePath().normalize();
    keycloak =
        new GenericContainer<>(IMAGE)
            .withCommand("start-dev", "--import-realm")
            .withEnv("KC_BOOTSTRAP_ADMIN_USERNAME", MASTER_ADMIN)
            .withEnv("KC_BOOTSTRAP_ADMIN_PASSWORD", MASTER_PASSWORD)
            .withCopyFileToContainer(
                MountableFile.forHostPath(root.resolve("keycloak/realm/timetable-realm.json")),
                "/opt/keycloak/data/import/timetable-realm.json")
            .withCopyFileToContainer(
                MountableFile.forHostPath(root.resolve("keycloak/dev/timetable-users-0.json")),
                "/opt/keycloak/data/import/timetable-users-0.json")
            .withExposedPorts(8080)
            .waitingFor(
                Wait.forHttp("/realms/timetable/.well-known/openid-configuration")
                    .forStatusCode(200)
                    .withStartupTimeout(Duration.ofMinutes(3)));
    keycloak.start();
    String url = "http://" + keycloak.getHost() + ":" + keycloak.getMappedPort(8080);
    try {
      String admin = masterToken(url);
      String clientId =
          get(url + "/admin/realms/timetable/clients?clientId=timetable-auth", admin)
              .get(0)
              .path("id")
              .asText();
      String secret =
          get(url + "/admin/realms/timetable/clients/" + clientId + "/client-secret", admin)
              .path("value")
              .asText();
      createUser(url, admin, PLAIN_USER, PLAIN_PASSWORD);
      createUser(url, admin, GUESSED_USER, GUESSED_PASSWORD);
      return Map.of(
          "timetable.auth.keycloak-url", url,
          "timetable.auth.client-secret", secret,
          "timetable.auth.cookie.secure", "false");
    } catch (IOException e) {
      throw new IllegalStateException("Keycloak test setup failed", e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("Keycloak test setup interrupted", e);
    }
  }

  @Override
  public void stop() {
    if (keycloak != null) {
      keycloak.stop();
    }
  }

  private String masterToken(String url) throws IOException, InterruptedException {
    String form =
        "grant_type=password&client_id=admin-cli&username="
            + enc(MASTER_ADMIN)
            + "&password="
            + enc(MASTER_PASSWORD);
    HttpResponse<String> response =
        http.send(
            HttpRequest.newBuilder(URI.create(url + "/realms/master/protocol/openid-connect/token"))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    return mapper.readTree(response.body()).path("access_token").asText();
  }

  private JsonNode get(String url, String token) throws IOException, InterruptedException {
    HttpResponse<String> response =
        http.send(
            HttpRequest.newBuilder(URI.create(url))
                .header("Authorization", "Bearer " + token)
                .build(),
            HttpResponse.BodyHandlers.ofString());
    return mapper.readTree(response.body());
  }

  private void createUser(String url, String token, String name, String password)
      throws IOException, InterruptedException {
    String user =
        """
        {"username":"%s","enabled":true,"email":"%s@timetable.localhost",
         "emailVerified":true,"firstName":"Test","lastName":"User",
         "credentials":[{"type":"password","value":"%s","temporary":false}]}
        """
            .formatted(name, name, password);
    HttpResponse<String> response =
        http.send(
            HttpRequest.newBuilder(URI.create(url + "/admin/realms/timetable/users"))
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(user))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    if (response.statusCode() != 201) {
      throw new IllegalStateException("Could not create " + name + ": " + response.body());
    }
  }

  private static String enc(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8);
  }
}
