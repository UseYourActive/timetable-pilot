package bg.tuvarna.timetable.commons.boundary;

import bg.tuvarna.timetable.api.model.ExamGroupInput;
import bg.tuvarna.timetable.api.model.ExamInput;
import bg.tuvarna.timetable.api.model.ExamSessionInput;
import bg.tuvarna.timetable.api.model.ExamSessionSettings;
import bg.tuvarna.timetable.api.model.TeacherAvailability;
import bg.tuvarna.timetable.api.model.TeacherPreferenceInput;
import com.fasterxml.jackson.annotation.JsonSetter;
import com.fasterxml.jackson.annotation.Nulls;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.deser.std.StringDeserializer;
import com.fasterxml.jackson.databind.introspect.Annotated;
import com.fasterxml.jackson.databind.introspect.AnnotatedMember;
import com.fasterxml.jackson.databind.introspect.NopAnnotationIntrospector;
import com.fasterxml.jackson.databind.module.SimpleModule;
import io.quarkus.jackson.ObjectMapperCustomizer;
import jakarta.inject.Singleton;
import java.io.IOException;
import java.util.Set;

/**
 * Refuses, while a request is read, what cannot be stored; {@link ProblemMappers} answers 400 with
 * the place of the mistake.
 */
@Singleton
public class StorableJson implements ObjectMapperCustomizer {

  /**
   * The documents whose lists must not have a {@code null} entry. A perfokarta export is not one of
   * them: the import skips its empty entries.
   */
  private static final Set<Class<?>> WITHOUT_GAPS =
      Set.of(
          ExamSessionInput.class,
          ExamSessionSettings.class,
          ExamInput.class,
          ExamGroupInput.class,
          TeacherPreferenceInput.class,
          TeacherAvailability.class);

  @Override
  public void customize(ObjectMapper mapper) {
    mapper.registerModule(
        new SimpleModule("storable-json") {
          @Override
          public void setupModule(SetupContext context) {
            super.setupModule(context);
            context.insertAnnotationIntrospector(new NoGaps());
          }
        }.addDeserializer(String.class, new StorableText()));
  }

  /** Behaves as if every list of {@link #WITHOUT_GAPS} said {@code contentNulls = FAIL}. */
  private static final class NoGaps extends NopAnnotationIntrospector {

    private static final long serialVersionUID = 1L;

    @Override
    public JsonSetter.Value findSetterInfo(Annotated a) {
      return a instanceof AnnotatedMember member
              && WITHOUT_GAPS.contains(member.getDeclaringClass())
          ? JsonSetter.Value.forContentNulls(Nulls.FAIL)
          : JsonSetter.Value.empty();
    }
  }

  /** Text without the character U+0000, which PostgreSQL stores neither as text nor in jsonb. */
  private static final class StorableText extends StringDeserializer {

    private static final long serialVersionUID = 1L;

    @Override
    public String deserialize(JsonParser parser, DeserializationContext context)
        throws IOException {
      String text = super.deserialize(parser, context);
      if (text != null && text.indexOf('\0') >= 0) {
        return context.reportInputMismatch(this, "Текстът съдържа непозволения знак U+0000.");
      }
      return text;
    }
  }
}
