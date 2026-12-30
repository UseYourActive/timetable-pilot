package bg.tuvarna.timetable.commons.boundary;

import static io.restassured.RestAssured.given;

import bg.tuvarna.timetable.settings.control.CalendarStore;
import bg.tuvarna.timetable.settings.entity.AcademicCalendar;
import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

/** A value of the server outside the limits of the contract is its own fault (#907). */
@QuarkusTest
@Tag("component")
class ReturnValueViolationTest {

  @Test
  @TestSecurity(user = "maria", roles = "staff")
  void a_wrong_return_value_stays_a_500() {
    // The mock is taken back after this test.
    QuarkusMock.installMockForType(new BrokenStore(), CalendarStore.class);

    given().get("/api/non-teaching-days").then().statusCode(500);
  }

  private static class BrokenStore extends CalendarStore {
    BrokenStore() {
      super(null, null, null);
    }

    @Override
    public AcademicCalendar calendar() {
      throw ProblemMappersTest.wrongReturnValue();
    }
  }
}
