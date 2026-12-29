package bg.tuvarna.timetable.it;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Finds the programs the tests start. A bare name such as "docker" leaves the choice to the
 * operating system, which may take a file of that name from the working directory (#727).
 */
final class Executables {

  private Executables() {}

  /** The absolute path of a program in the directories of the environment variable PATH. */
  static Path find(String name) {
    return find(name, System.getenv("PATH"));
  }

  /**
   * The first program of this name in the absolute directories of a search path. Empty and relative
   * entries mean the working directory or something below it, so they are skipped.
   */
  static Path find(String name, String searchPath) {
    return Pattern.compile(File.pathSeparator, Pattern.LITERAL)
        .splitAsStream(searchPath == null ? "" : searchPath)
        .map(Path::of)
        .filter(Path::isAbsolute)
        .flatMap(dir -> Stream.of(dir.resolve(name), dir.resolve(name + ".exe")))
        .filter(file -> Files.isRegularFile(file) && Files.isExecutable(file))
        .findFirst()
        .orElseThrow(() ->
            new IllegalStateException(
                name + " is in no absolute directory of PATH: " + searchPath));
  }
}
