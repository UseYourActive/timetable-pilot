package bg.tuvarna.timetable.session.boundary;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.not;

import bg.tuvarna.timetable.session.control.LoginAttemptLimiter;
import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Login, refresh and logout against a real Keycloak with the production realm (ticket 24). */
@QuarkusTest
@Tag("component")
@QuarkusTestResource(value = KeycloakResource.class, restrictToAnnotatedClass = false)
class SessionResourceTest {

  static final String ADMIN = "admin.dev";
  static final String ADMIN_PASSWORD = "dev-admin-password";

  @Inject LoginAttemptLimiter limiter;

  @BeforeEach
  void forgetFailures() {
    limiter.reset();
  }

  static Response login(String username, String password) {
    return given()
        .contentType(ContentType.JSON)
        .body("{\"username\":\"" + username + "\",\"password\":\"" + password + "\"}")
        .post("/auth/login");
  }

  @Test
  void login_returns_the_access_token_and_sets_the_refresh_token_as_an_http_only_cookie() {
    Response response = login(ADMIN, ADMIN_PASSWORD);

    response
        .then()
        .statusCode(200)
        .header("Cache-Control", "no-store")
        .body("accessToken", not(empty()))
        .body("expiresIn", greaterThan(0))
        .body("roles", containsInAnyOrder("admin", "staff"))
        .body("$", not(org.hamcrest.Matchers.hasKey("refreshToken")));
    String cookie = response.getHeader("Set-Cookie");
    assertThat(cookie)
        .startsWith(SessionResource.COOKIE + "=")
        .containsIgnoringCase("HttpOnly")
        .containsIgnoringCase("SameSite=Strict")
        .contains("Path=/auth");
    assertThat(response.getCookie(SessionResource.COOKIE)).isNotBlank();
  }

  @Test
  void wrong_user_and_wrong_password_give_the_same_401() {
    Response wrongPassword = login(KeycloakResource.GUESSED_USER, "not-the-password");
    Response wrongUser = login("nobody.test", KeycloakResource.GUESSED_PASSWORD);

    assertThat(wrongPassword.statusCode()).isEqualTo(401);
    assertThat(wrongUser.statusCode()).isEqualTo(401);
    assertThat(wrongPassword.contentType()).isEqualTo(wrongUser.contentType());
    assertThat(wrongPassword.body().asString()).isEqualTo(wrongUser.body().asString());
    assertThat(wrongPassword.body().asString())
        .doesNotContainIgnoringCase("password is")
        .doesNotContainIgnoringCase("unknown user")
        .doesNotContain("nobody.test");
    assertThat(wrongPassword.getHeader("Set-Cookie")).isNull();
  }

  @Test
  void after_too_many_failures_for_one_user_the_answer_is_429_even_with_the_right_password() {
    for (int i = 0; i < 5; i++) {
      login(KeycloakResource.GUESSED_USER, "wrong-" + i).then().statusCode(401);
    }

    login(KeycloakResource.GUESSED_USER, KeycloakResource.GUESSED_PASSWORD)
        .then()
        .statusCode(429)
        .contentType("application/problem+json")
        .header("Retry-After", Integer::parseInt, greaterThan(0));
  }

  @Test
  void after_too_many_failures_from_one_address_the_answer_is_429_for_any_user() {
    for (int i = 0; i < 20; i++) {
      login("nobody" + i + ".test", "wrong-password").then().statusCode(401);
    }

    login(ADMIN, ADMIN_PASSWORD).then().statusCode(429);
  }

  @Test
  void a_forged_forwarded_address_does_not_escape_the_address_limit() {
    for (int i = 0; i < 20; i++) {
      given()
          .contentType(ContentType.JSON)
          .header("X-Forwarded-For", "10.0." + i + "." + (i + 1))
          .body("{\"username\":\"spray" + i + ".test\",\"password\":\"wrong-password\"}")
          .post("/auth/login")
          .then()
          .statusCode(401);
    }

    given()
        .contentType(ContentType.JSON)
        .header("X-Forwarded-For", "10.9.9.9")
        .body("{\"username\":\"" + ADMIN + "\",\"password\":\"" + ADMIN_PASSWORD + "\"}")
        .post("/auth/login")
        .then()
        .statusCode(429);
  }

  @Test
  void a_missing_password_is_400() {
    given()
        .contentType(ContentType.JSON)
        .body("{\"username\":\"" + ADMIN + "\"}")
        .post("/auth/login")
        .then()
        .statusCode(400);
  }

  @Test
  void refresh_with_the_cookie_gives_a_new_access_token_and_a_new_cookie() {
    String refresh = login(ADMIN, ADMIN_PASSWORD).getCookie(SessionResource.COOKIE);

    Response renewed = given().cookie(SessionResource.COOKIE, refresh).post("/auth/refresh");

    renewed
        .then()
        .statusCode(200)
        .body("accessToken", not(empty()))
        .body("roles", containsInAnyOrder("admin", "staff"));
    assertThat(renewed.getCookie(SessionResource.COOKIE)).isNotBlank();
  }

  @Test
  void refresh_without_a_cookie_or_with_a_forged_one_is_401() {
    given().post("/auth/refresh").then().statusCode(401);
    given()
        .cookie(SessionResource.COOKIE, "forged")
        .post("/auth/refresh")
        .then()
        .statusCode(401)
        .header("Set-Cookie", org.hamcrest.Matchers.containsString("Max-Age=0"));
  }

  @Test
  void logout_ends_the_session_so_the_refresh_cookie_no_longer_works() {
    String refresh = login(ADMIN, ADMIN_PASSWORD).getCookie(SessionResource.COOKIE);

    given()
        .cookie(SessionResource.COOKIE, refresh)
        .post("/auth/logout")
        .then()
        .statusCode(204)
        .header("Set-Cookie", org.hamcrest.Matchers.containsString("Max-Age=0"));
    given().cookie(SessionResource.COOKIE, refresh).post("/auth/refresh").then().statusCode(401);
  }

  @Test
  void logout_without_a_session_is_204() {
    given().post("/auth/logout").then().statusCode(204);
  }

  @Test
  void a_full_login_writes_neither_tokens_nor_passwords_to_the_log() {
    String access;
    String refresh;
    String renewedAccess;
    String renewedRefresh;
    String log;
    try (LogCapture capture = new LogCapture()) {
      login(KeycloakResource.GUESSED_USER, "a-wrong-password-123").then().statusCode(401);
      Response session = login(ADMIN, ADMIN_PASSWORD);
      access = session.path("accessToken");
      refresh = session.getCookie(SessionResource.COOKIE);
      Response renewed = given().cookie(SessionResource.COOKIE, refresh).post("/auth/refresh");
      renewedAccess = renewed.path("accessToken");
      renewedRefresh = renewed.getCookie(SessionResource.COOKIE);
      given()
          .cookie(SessionResource.COOKIE, renewedRefresh)
          .post("/auth/logout")
          .then()
          .statusCode(204);
      assertThat(capture.count()).as("the service logs the login").isPositive();
      log = capture.text();
    }

    assertThat(log)
        .contains(ADMIN)
        .doesNotContain(ADMIN_PASSWORD)
        .doesNotContain("a-wrong-password-123")
        .doesNotContain(access)
        .doesNotContain(refresh)
        .doesNotContain(renewedAccess)
        .doesNotContain(renewedRefresh)
        .doesNotContain(access.substring(access.lastIndexOf('.') + 1));
  }
}
