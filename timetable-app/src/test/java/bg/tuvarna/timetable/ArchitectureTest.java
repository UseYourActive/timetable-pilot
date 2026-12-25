package bg.tuvarna.timetable;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.lang.ArchRule;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** The BCE rules of the blueprint (section 3), enforced on the production code. */
class ArchitectureTest {

  private static final String ROOT = "bg.tuvarna.timetable";
  private static JavaClasses classes;

  @BeforeAll
  static void importClasses() {
    classes =
        new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .withImportOption(location -> !location.contains("/bg/tuvarna/timetable/db/"))
            .withImportOption(location -> !location.contains("/bg/tuvarna/timetable/api/"))
            .importPackages(ROOT);
  }

  @Test
  void every_class_lives_in_boundary_control_or_entity_of_a_component() {
    ArchRule rule =
        classes()
            .should()
            .resideInAnyPackage(
                ROOT + ".*.boundary..", ROOT + ".*.control..", ROOT + ".*.entity..");
    rule.check(classes);
  }

  @Test
  void control_does_not_call_boundary() {
    noClasses()
        .that()
        .resideInAPackage("..control..")
        .should()
        .dependOnClassesThat()
        .resideInAPackage("..boundary..")
        .check(classes);
  }

  @Test
  void entity_calls_neither_control_nor_boundary() {
    noClasses()
        .that()
        .resideInAPackage("..entity..")
        .should()
        .dependOnClassesThat()
        .resideInAnyPackage("..control..", "..boundary..")
        .check(classes);
  }

  @Test
  void no_boundary_to_boundary_calls_between_components() {
    slices()
        .matching(ROOT + ".(*).boundary..")
        .should()
        .notDependOnEachOther()
        .ignoreDependency(
            com.tngtech.archunit.base.DescribedPredicate.alwaysTrue(),
            com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAPackage(
                ROOT + ".commons.."))
        .check(classes);
  }

  @Test
  void entities_do_not_use_the_rest_or_persistence_apis() {
    noClasses()
        .that()
        .resideInAPackage("..entity..")
        .should()
        .dependOnClassesThat()
        .resideInAnyPackage("jakarta.ws.rs..", "org.jooq..", ROOT + ".db..", ROOT + ".api..")
        .check(classes);
  }

  @Test
  void jpa_classes_stay_out_of_entity_packages() {
    noClasses()
        .that()
        .resideInAPackage("..entity..")
        .should()
        .dependOnClassesThat()
        .resideInAnyPackage("jakarta.persistence..", "io.quarkus.hibernate..", "org.hibernate..")
        .orShould()
        .beAnnotatedWith("jakarta.persistence.Entity")
        .because("JPA entities live in control; entity holds plain domain records (ADR 0007)")
        .check(classes);
  }
}
