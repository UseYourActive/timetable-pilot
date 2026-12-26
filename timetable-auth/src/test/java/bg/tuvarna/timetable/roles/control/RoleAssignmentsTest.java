package bg.tuvarna.timetable.roles.control;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.roles.control.RoleAssignments.Outcome;
import bg.tuvarna.timetable.session.entity.KeycloakUnavailable;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.ws.rs.ProcessingException;
import jakarta.ws.rs.core.Response;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Keycloak's answers mapped to outcomes, with a fake admin API. */
class RoleAssignmentsTest {

  private static final String STAFF_ROLE = "[{\"id\":\"r1\",\"name\":\"staff\"}]";

  /** Answers each call with the next status and body. */
  private static final class FakeAdmin implements KeycloakAdminClient {
    final List<Object[]> answers = new ArrayList<>();
    final List<String> calls = new ArrayList<>();

    FakeAdmin answer(int status, String body) {
      answers.add(new Object[] {status, body});
      return this;
    }

    private Response next(String call) {
      calls.add(call);
      if (answers.isEmpty()) {
        throw new ProcessingException("connection refused");
      }
      Object[] a = answers.remove(0);
      return Response.status((int) a[0]).entity(a[1]).build();
    }

    @Override
    public Response findUsers(String authorization, String realm, String username, boolean exact) {
      return next("find");
    }

    @Override
    public Response realmRoles(String authorization, String realm, String userId) {
      return next("assigned");
    }

    @Override
    public Response availableRealmRoles(String authorization, String realm, String userId) {
      return next("available");
    }

    @Override
    public Response addRealmRoles(
        String authorization, String realm, String userId, JsonNode roles) {
      return next("add");
    }

    @Override
    public Response removeRealmRoles(
        String authorization, String realm, String userId, JsonNode roles) {
      return next("remove");
    }
  }

  private final FakeAdmin keycloak = new FakeAdmin();
  private final RoleAssignments assignments =
      new RoleAssignments(keycloak, new ObjectMapper(), "timetable");

  @Test
  void a_role_is_given_when_it_is_still_available() {
    keycloak.answer(200, "[{\"id\":\"u1\"}]").answer(200, STAFF_ROLE).answer(204, "");

    assertThat(assignments.assign("t", "ana", "staff")).isEqualTo(Outcome.DONE);
    assertThat(keycloak.calls).containsExactly("find", "available", "add");
  }

  @Test
  void a_role_is_taken_when_the_user_has_it() {
    keycloak.answer(200, "[{\"id\":\"u1\"}]").answer(200, STAFF_ROLE).answer(204, "");

    assertThat(assignments.remove("t", "ana", "staff")).isEqualTo(Outcome.DONE);
    assertThat(keycloak.calls).containsExactly("find", "assigned", "remove");
  }

  @Test
  void nothing_changes_when_the_role_is_already_given() {
    keycloak.answer(200, "[{\"id\":\"u1\"}]").answer(200, "[{\"id\":\"r2\",\"name\":\"admin\"}]");

    assertThat(assignments.assign("t", "ana", "staff")).isEqualTo(Outcome.DONE);
    assertThat(keycloak.calls).containsExactly("find", "available");
  }

  @Test
  void an_unknown_user_is_reported() {
    keycloak.answer(200, "[]");
    assertThat(assignments.assign("t", "nobody", "staff")).isEqualTo(Outcome.NO_SUCH_USER);

    keycloak.answer(200, "{}");
    assertThat(assignments.assign("t", "nobody", "staff")).isEqualTo(Outcome.NO_SUCH_USER);
  }

  @Test
  void a_refusal_by_keycloak_at_any_step_is_forbidden() {
    keycloak.answer(403, "");
    assertThat(assignments.assign("t", "ana", "staff")).isEqualTo(Outcome.FORBIDDEN);

    keycloak.answer(200, "[{\"id\":\"u1\"}]").answer(401, "");
    assertThat(assignments.assign("t", "ana", "staff")).isEqualTo(Outcome.FORBIDDEN);

    keycloak.answer(200, "[{\"id\":\"u1\"}]").answer(200, STAFF_ROLE).answer(403, "");
    assertThat(assignments.remove("t", "ana", "staff")).isEqualTo(Outcome.FORBIDDEN);
  }

  @Test
  void a_failing_or_unreachable_keycloak_is_unavailable() {
    keycloak.answer(500, "");
    assertThatThrownBy(() -> assignments.assign("t", "ana", "staff"))
        .isInstanceOf(KeycloakUnavailable.class);

    keycloak.answer(200, "[{\"id\":\"u1\"}]").answer(200, STAFF_ROLE).answer(500, "");
    assertThatThrownBy(() -> assignments.assign("t", "ana", "staff"))
        .isInstanceOf(KeycloakUnavailable.class);

    assertThatThrownBy(() -> assignments.assign("t", "ana", "staff"))
        .isInstanceOf(KeycloakUnavailable.class);

    keycloak.answer(200, "not json");
    assertThatThrownBy(() -> assignments.assign("t", "ana", "staff"))
        .isInstanceOf(KeycloakUnavailable.class);
  }
}
