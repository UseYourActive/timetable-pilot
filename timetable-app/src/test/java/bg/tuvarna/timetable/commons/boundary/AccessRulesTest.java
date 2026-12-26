package bg.tuvarna.timetable.commons.boundary;

import static org.assertj.core.api.Assertions.assertThat;

import bg.tuvarna.timetable.commons.boundary.AccessTable.Row;
import bg.tuvarna.timetable.commons.boundary.AccessTable.Rule;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import jakarta.annotation.security.DenyAll;
import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.HttpMethod;
import jakarta.ws.rs.Path;
import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

/**
 * Every operation of the contract has an access rule (Q004): a row in {@code
 * docs/architecture/access.md} and the same rule as {@code @PermitAll} or {@code @RolesAllowed} on
 * its resource. A new endpoint without a rule makes this test, and so the build, fail.
 */
class AccessRulesTest {

  private static final Set<String> STAFF_ROLES = Set.of(Roles.STAFF, Roles.ADMIN);

  /** One operation of the generated JAX-RS interfaces and the resource class that implements it. */
  record Operation(String name, String method, String path, Rule rule) {}

  @Test
  void every_operation_of_the_contract_has_a_row_in_the_access_table() {
    Map<String, Row> table = table();
    List<String> missing =
        operations().keySet().stream().filter(name -> !table.containsKey(name)).toList();
    assertThat(missing).as("operations without a row in docs/architecture/access.md").isEmpty();
    assertThat(table.keySet())
        .as("rows of docs/architecture/access.md without an operation")
        .isSubsetOf(operations().keySet());
  }

  @Test
  void every_resource_method_carries_the_rule_of_its_row() {
    Map<String, Row> table = table();
    List<String> wrong = new ArrayList<>();
    for (Operation op : operations().values()) {
      Row row = table.get(op.name());
      if (row != null
          && (op.rule() != expected(row.rule())
              || !op.method().equals(row.method())
              || !op.path().equals(row.path()))) {
        wrong.add(op + " but the table says " + row);
      }
    }
    assertThat(wrong).isEmpty();
  }

  @Test
  void an_operation_without_an_annotation_has_no_rule() throws NoSuchMethodException {
    // The check itself: a method like a new endpoint without @PermitAll or @RolesAllowed is found.
    Method bare = Unannotated.class.getDeclaredMethod("newEndpoint");
    assertThat(rule(bare, Unannotated.class)).isNull();
    Method open = Unannotated.class.getDeclaredMethod("open");
    assertThat(rule(open, Unannotated.class)).isEqualTo(Rule.PUBLIC);
  }

  /** PermitAll is one annotation for public and published; the resource filters drafts itself. */
  private static Rule expected(Rule row) {
    return row == Rule.PUBLISHED ? Rule.PUBLIC : row;
  }

  private static Map<String, Row> table() {
    return AccessTable.read().rows().stream()
        .collect(Collectors.toMap(Row::operation, Function.identity()));
  }

  /** The operations of the contract by name, with the rule found on their resource methods. */
  static Map<String, Operation> operations() {
    var classes =
        new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("bg.tuvarna.timetable");
    Map<String, Operation> operations = new TreeMap<>();
    for (JavaClass api : classes) {
      if (!api.isInterface()
          || !api.getPackageName().equals("bg.tuvarna.timetable.api")
          || !api.isAnnotatedWith(Path.class)) {
        continue;
      }
      Class<?> contract = api.reflect();
      List<Class<?>> resources =
          classes.stream()
              .filter(c -> !c.isInterface() && c.isAssignableTo(contract))
              .<Class<?>>map(JavaClass::reflect)
              .toList();
      assertThat(resources).as("resources implementing " + contract.getSimpleName()).hasSize(1);
      Class<?> resource = resources.getFirst();
      String base = contract.getAnnotation(Path.class).value();
      for (Method method : contract.getMethods()) {
        String http = httpMethod(method);
        if (http == null) {
          continue;
        }
        Path sub = method.getAnnotation(Path.class);
        String path = sub == null ? base : base + sub.value();
        Method impl;
        try {
          impl = resource.getMethod(method.getName(), method.getParameterTypes());
        } catch (NoSuchMethodException e) {
          throw new IllegalStateException(e);
        }
        operations.put(
            method.getName(), new Operation(method.getName(), http, path, rule(impl, resource)));
      }
    }
    assertThat(operations).as("operations of the contract").isNotEmpty();
    return operations;
  }

  private static @Nullable String httpMethod(Method method) {
    for (Annotation a : method.getAnnotations()) {
      HttpMethod http = a.annotationType().getAnnotation(HttpMethod.class);
      if (http != null) {
        return http.value();
      }
    }
    return null;
  }

  /** The rule of a resource method: its own annotation, else its class's; null when it has none. */
  static @Nullable Rule rule(Method method, Class<?> resource) {
    Rule own =
        rule(method.getAnnotation(PermitAll.class), method.getAnnotation(RolesAllowed.class));
    if (own != null || method.isAnnotationPresent(DenyAll.class)) {
      return own;
    }
    return rule(
        resource.getAnnotation(PermitAll.class), resource.getAnnotation(RolesAllowed.class));
  }

  private static @Nullable Rule rule(@Nullable PermitAll permit, @Nullable RolesAllowed roles) {
    if (permit != null) {
      return Rule.PUBLIC;
    }
    if (roles != null && Set.copyOf(Arrays.asList(roles.value())).equals(STAFF_ROLES)) {
      return Rule.STAFF;
    }
    return null;
  }

  /** A resource as a careless change would leave it. */
  static class Unannotated {
    void newEndpoint() {}

    @PermitAll
    void open() {}
  }
}
