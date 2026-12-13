package bg.tuvarna.timetable.commons.boundary;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * The success status of a resource method that implements a generated contract interface (where the
 * JAX-RS annotations live on the interface and {@code @ResponseStatus} is not honoured), such as
 * 201 for a create.
 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface SuccessStatus {
  int value();
}
