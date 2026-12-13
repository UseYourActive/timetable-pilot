package bg.tuvarna.timetable.datasets.entity;

/**
 * How the official sheets name a specialty (resource {@code specialties.csv}).
 *
 * @param name full name as in the perfokarta export
 * @param code short code on the sheets, such as СИТ
 * @param stream stream (поток) of Bulgarian-taught groups, such as VI
 * @param englishStream stream of English-taught groups, such as VIII
 */
public record SpecialtyInfo(String name, String code, String stream, String englishStream) {

  /** The stream of a group taught in the given language. */
  public String streamFor(String language) {
    return "BULGARIAN".equals(language) ? stream : englishStream;
  }
}
