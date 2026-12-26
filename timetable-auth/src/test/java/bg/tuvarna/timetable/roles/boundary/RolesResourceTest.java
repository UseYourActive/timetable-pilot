package bg.tuvarna.timetable.roles.boundary;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;

import bg.tuvarna.timetable.session.boundary.KeycloakTestUsers;
import bg.tuvarna.timetable.session.control.LoginAttemptLimiter;
import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** Role assignment against a real Keycloak: only administrators may change roles (ticket 24). */
@QuarkusTest
@Tag("component")
class RolesResourceTest {

  private static final String PATH = "/auth/users/{username}/roles/{role}";

  @Inject LoginAttemptLimiter limiter;

  @BeforeEach
  void forgetFailures() {
    limiter.reset();
  }

  private static String token(String username, String password) {
    return given()
        .contentType(ContentType.JSON)
        .body("{\"username\":\"" + username + "\",\"password\":\"" + password + "\"}")
        .post("/auth/login")
        .then()
        .statusCode(200)
        .extract()
        .path("accessToken");
  }

  private static String admin() {
    return token(KeycloakTestUsers.ADMIN, KeycloakTestUsers.ADMIN_PASSWORD);
  }

  private static io.restassured.response.ValidatableResponse plainUserRoles() {
    return given()
        .contentType(ContentType.JSON)
        .body(
            "{\"username\":\""
                + KeycloakTestUsers.PLAIN_USER
                + "\",\"password\":\""
                + KeycloakTestUsers.PLAIN_PASSWORD
                + "\"}")
        .post("/auth/login")
        .then()
        .statusCode(200);
  }

  @Test
  void an_administrator_gives_and_takes_a_role() {
    String admin = admin();

    given()
        .auth()
        .oauth2(admin)
        .put(PATH, KeycloakTestUsers.PLAIN_USER, "staff")
        .then()
        .statusCode(204);
    plainUserRoles().body("roles", contains("staff"));

    given()
        .auth()
        .oauth2(admin)
        .delete(PATH, KeycloakTestUsers.PLAIN_USER, "staff")
        .then()
        .statusCode(204);
    plainUserRoles().body("roles", empty());
  }

  @Test
  void staff_may_not_assign_roles() {
    String staff = token(KeycloakTestUsers.STAFF, KeycloakTestUsers.STAFF_PASSWORD);

    given().auth().oauth2(staff).put(PATH, KeycloakTestUsers.STAFF, "admin").then().statusCode(403);
    given()
        .auth()
        .oauth2(staff)
        .delete(PATH, KeycloakTestUsers.ADMIN, "admin")
        .then()
        .statusCode(403);
    token(KeycloakTestUsers.STAFF, KeycloakTestUsers.STAFF_PASSWORD);
  }

  @Test
  void a_user_without_roles_may_not_assign_roles() {
    String plain = token(KeycloakTestUsers.PLAIN_USER, KeycloakTestUsers.PLAIN_PASSWORD);

    given()
        .auth()
        .oauth2(plain)
        .put(PATH, KeycloakTestUsers.PLAIN_USER, "admin")
        .then()
        .statusCode(403);
  }

  @Test
  void without_a_token_or_with_a_forged_one_the_answer_is_401() {
    given().put(PATH, KeycloakTestUsers.PLAIN_USER, "staff").then().statusCode(401);
    given()
        .auth()
        .oauth2("forged.token.value")
        .delete(PATH, KeycloakTestUsers.PLAIN_USER, "staff")
        .then()
        .statusCode(401);
  }

  @Test
  void an_unknown_user_is_404() {
    given().auth().oauth2(admin()).put(PATH, "nobody.test", "staff").then().statusCode(404);
  }

  @Test
  void a_role_outside_admin_and_staff_is_400() {
    given()
        .auth()
        .oauth2(admin())
        .put(PATH, KeycloakTestUsers.PLAIN_USER, "manage-users")
        .then()
        .statusCode(400);
  }
}
