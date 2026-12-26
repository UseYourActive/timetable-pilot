package bg.tuvarna.timetable.commons.boundary;

import bg.tuvarna.timetable.Fixtures;
import java.io.IOException;
import java.nio.file.Files;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The table of endpoints and their access rules in {@code docs/architecture/access.md} (Q004). */
record AccessTable(List<Row> rows) {

  /** Who may call an endpoint. */
  enum Rule {
    /** Everybody, also without login. */
    PUBLIC,
    /** Everybody a published timetable or exam schedule; staff and admin every one. */
    PUBLISHED,
    /** The roles staff and admin only. */
    STAFF
  }

  /** One row: the operation of the contract, its HTTP method and path, and its rule. */
  record Row(String operation, String method, String path, Rule rule) {

    /** The path with a fresh, unknown id in every path parameter. */
    String withUnknownIds() {
      return path.replaceAll("\\{[^}]+}", java.util.UUID.randomUUID().toString());
    }

    @Override
    public String toString() {
      return method + " " + path + " (" + operation + ", " + rule.name().toLowerCase() + ")";
    }
  }

  private static final Pattern ROW =
      Pattern.compile(
          "^\\|\\s*(\\w+)\\s*\\|\\s*(GET|POST|PUT|DELETE|PATCH)\\s*\\|\\s*(\\S+)\\s*\\|\\s*(\\w+)\\s*\\|$");

  static AccessTable read() {
    try {
      List<Row> rows =
          Files.readAllLines(Fixtures.locateFile("docs/architecture/access.md")).stream()
              .map(String::strip)
              .map(ROW::matcher)
              .filter(Matcher::matches)
              .map(m ->
                  new Row(
                      m.group(1), m.group(2), m.group(3), Rule.valueOf(m.group(4).toUpperCase())))
              .toList();
      if (rows.isEmpty()) {
        throw new IllegalStateException("docs/architecture/access.md has no access table");
      }
      return new AccessTable(rows);
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
  }
}
