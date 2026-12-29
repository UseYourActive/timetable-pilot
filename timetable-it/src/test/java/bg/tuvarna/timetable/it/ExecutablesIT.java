package bg.tuvarna.timetable.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.AnnotatedElementContext;
import org.junit.jupiter.api.extension.ExtensionContext;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.api.io.TempDirFactory;

/** Needs no container; an IT because CI runs only the integration tests of this module. */
class ExecutablesIT {

  /** Below the working directory, so that a relative entry of the search path can name it. */
  @TempDir(factory = BelowWorkingDirectory.class)
  Path planted;

  @TempDir Path installed;

  private String relative;

  @BeforeEach
  void a_planted_and_an_installed_program() throws IOException {
    program(planted);
    program(installed);
    relative = Path.of("").toAbsolutePath().relativize(planted.toAbsolutePath()).toString();
  }

  @Test
  void a_program_in_a_relative_directory_is_never_chosen() {
    assertThat(Path.of(relative, "docker")).isExecutable();

    assertThat(Executables.find("docker", relative + File.pathSeparator + installed))
        .isAbsolute()
        .isEqualTo(installed.resolve("docker"));
    assertThatIllegalStateException()
        .isThrownBy(() -> Executables.find("docker", relative))
        .withMessageContaining("docker is in no absolute directory of PATH");
  }

  @Test
  void an_empty_entry_is_not_the_working_directory() {
    assertThat(Executables.find("docker", File.pathSeparator + installed))
        .isEqualTo(installed.resolve("docker"));
    assertThatIllegalStateException().isThrownBy(() -> Executables.find("docker", ""));
    assertThatIllegalStateException().isThrownBy(() -> Executables.find("docker", null));
  }

  @Test
  void a_directory_with_the_name_of_the_program_is_passed_over() throws IOException {
    Path other = Files.createDirectories(installed.resolve("other"));
    Files.createDirectory(other.resolve("docker"));

    assertThat(Executables.find("docker", other + File.pathSeparator + installed))
        .isEqualTo(installed.resolve("docker"));
  }

  /** Creates the temporary directory in the build directory of the module. */
  static class BelowWorkingDirectory implements TempDirFactory {
    @Override
    public Path createTempDirectory(AnnotatedElementContext element, ExtensionContext context)
        throws IOException {
      return Files.createTempDirectory(Files.createDirectories(Path.of("target")), "planted");
    }
  }

  private static void program(Path dir) throws IOException {
    Path file = Files.createFile(dir.resolve("docker"));
    assertThat(file.toFile().setExecutable(true)).isTrue();
  }
}
