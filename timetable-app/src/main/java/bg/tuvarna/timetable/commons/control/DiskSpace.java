package bg.tuvarna.timetable.commons.control;

import io.micrometer.core.instrument.binder.jvm.DiskSpaceMetrics;
import jakarta.enterprise.inject.Produces;
import jakarta.inject.Singleton;
import java.io.File;

/**
 * The free and total space of the disk the server runs on (#317), as {@code disk_free_bytes} and
 * {@code disk_total_bytes}: the alert {@code LittleDiskSpace} reads them. Inside the container the
 * root is the disk of Docker, which also holds the volumes of the databases.
 */
public class DiskSpace {

  /** The disk of the root directory; Quarkus binds every {@code MeterBinder} bean. */
  @Produces
  @Singleton
  DiskSpaceMetrics root() {
    return new DiskSpaceMetrics(new File("/"));
  }
}
