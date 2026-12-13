package bg.tuvarna.timetable.commons.boundary;

import jakarta.ws.rs.container.ContainerResponseContext;
import jakarta.ws.rs.container.ResourceInfo;
import java.lang.reflect.Method;
import org.jboss.resteasy.reactive.server.ServerResponseFilter;

/** Applies {@link SuccessStatus} to 200 responses. */
public class SuccessStatusFilter {

  @ServerResponseFilter
  public void apply(ContainerResponseContext response, ResourceInfo resource) {
    if (response.getStatus() != 200 || resource.getResourceMethod() == null) {
      return;
    }
    Method contract = resource.getResourceMethod();
    try {
      Method implementation =
          resource.getResourceClass().getMethod(contract.getName(), contract.getParameterTypes());
      SuccessStatus status = implementation.getAnnotation(SuccessStatus.class);
      if (status != null) {
        response.setStatus(status.value());
      }
    } catch (NoSuchMethodException e) {
      // Not one of ours: keep the status.
    }
  }
}
