package bg.tuvarna.timetable.commons.boundary;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import bg.tuvarna.timetable.commons.boundary.ProblemMappers.OutOfLimits;
import io.quarkus.hibernate.validator.runtime.jaxrs.ResteasyReactiveViolationException;
import jakarta.validation.Valid;
import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.List;
import org.hibernate.validator.messageinterpolation.ParameterMessageInterpolator;
import org.junit.jupiter.api.Test;

/** The Bulgarian answer to a request outside the limits of the contract (#907). */
class ProblemMappersTest {

  private static final String CLOCK = "^([01][0-9]|2[0-3]):[0-5][0-9]$";

  record Slot(@NotNull @Min(1) @Max(13) Integer hour) {}

  record Body(
      @Size(min = 1, max = 3) String name,
      @Size(min = 1, max = 2) List<@Valid Slot> slots,
      List<@Pattern(regexp = CLOCK) String> starts) {}

  /** Limits as the contract generates them. */
  static class Operations {
    @Min(1)
    public Integer save(@Valid @NotNull Body body) {
      return 0;
    }

    public void saveAll(@NotNull List<@Valid Slot> list) {}

    public void read(@NotNull @Min(1900) Integer year, @Pattern(regexp = "^a+$") String key) {}
  }

  /** What the validation throws for a call with these arguments. */
  private static ResteasyReactiveViolationException refused(String operation, Object... arguments) {
    try (ValidatorFactory factory = factory()) {
      return new ResteasyReactiveViolationException(
          factory
              .getValidator()
              .forExecutables()
              .validateParameters(new Operations(), method(operation), arguments));
    }
  }

  /** What the validation throws when the server itself returns a value outside the limits. */
  static ResteasyReactiveViolationException wrongReturnValue() {
    try (ValidatorFactory factory = factory()) {
      return new ResteasyReactiveViolationException(
          factory
              .getValidator()
              .forExecutables()
              .validateReturnValue(new Operations(), method("save"), 0));
    }
  }

  private static ValidatorFactory factory() {
    return Validation.byDefaultProvider()
        .configure()
        .messageInterpolator(new ParameterMessageInterpolator())
        .buildValidatorFactory();
  }

  private static Method method(String name) {
    return Arrays.stream(Operations.class.getDeclaredMethods())
        .filter(m -> m.getName().equals(name))
        .findFirst()
        .orElseThrow();
  }

  private static OutOfLimits answer(String operation, Object... arguments) {
    Response response = new ProblemMappers().outOfLimits(refused(operation, arguments));
    assertThat(response.getStatus()).isEqualTo(400);
    assertThat(response.getMediaType()).isEqualTo(MediaType.APPLICATION_JSON_TYPE);
    return (OutOfLimits) response.getEntity();
  }

  private static Body body(String name, List<Slot> slots, String... starts) {
    return new Body(name, slots, List.of(starts));
  }

  private static final List<Slot> FINE = List.of(new Slot(1));

  @Test
  void a_parameter_keeps_its_name() {
    assertThat(answer("read", 1899, "a").detail())
        .isEqualTo("Грешно поле year: стойността трябва да е поне 1900.");
    assertThat(answer("read", null, "a").detail())
        .isEqualTo("Грешно поле year: липсва задължително поле.");
  }

  @Test
  void a_field_in_a_body_is_named_without_the_operation_and_the_body() {
    assertThat(answer("save", body("abcd", FINE)).detail())
        .isEqualTo("Грешно поле name: текстът може да е най-много 3 знака.");
    assertThat(answer("save", body("a", List.of(new Slot(1), new Slot(14)))).detail())
        .isEqualTo("Грешно поле slots[1].hour: стойността трябва да е най-много 13.");
  }

  @Test
  void an_entry_of_a_list_is_named_by_its_place() {
    assertThat(answer("saveAll", List.of(new Slot(0))).detail())
        .isEqualTo("Грешно поле [0].hour: стойността трябва да е поне 1.");
    assertThat(answer("save", body("a", FINE, "09:00", "9")).detail())
        .isEqualTo(
            "Грешно поле starts[1]: стойността не е в очаквания вид (час се пише като 09:00).");
  }

  @Test
  void too_short_and_too_long_are_told_apart_for_texts_and_lists() {
    assertThat(answer("save", body("", FINE)).detail())
        .isEqualTo("Грешно поле name: броят на знаците трябва да е поне 1.");
    assertThat(answer("save", body("a", List.of())).detail())
        .isEqualTo("Грешно поле slots: броят на елементите трябва да е поне 1.");
    Slot slot = new Slot(1);
    assertThat(answer("save", body("a", List.of(slot, slot, slot))).detail())
        .isEqualTo("Грешно поле slots: броят на елементите трябва да е най-много 2.");
  }

  @Test
  void two_broken_limits_are_sorted_by_field_and_listed() {
    OutOfLimits answer = answer("read", 1, "b");

    assertThat(answer.detail())
        .isEqualTo(
            "Грешно поле key: непозволена стойност. "
                + "Грешно поле year: стойността трябва да е поне 1900.");
    assertThat(answer.violations())
        .extracting(ProblemMappers.Violation::field)
        .containsExactly("read.key", "read.year");
  }

  @Test
  void a_wrong_return_value_is_no_fault_of_the_request() {
    ResteasyReactiveViolationException fault = wrongReturnValue();
    ProblemMappers mappers = new ProblemMappers();

    assertThat(fault.getConstraintViolations()).hasSize(1);
    assertThatThrownBy(() -> mappers.outOfLimits(fault)).isSameAs(fault);
  }
}
