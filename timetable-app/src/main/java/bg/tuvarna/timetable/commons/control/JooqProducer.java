package bg.tuvarna.timetable.commons.control;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Produces;
import org.jooq.DSLContext;
import org.jooq.SQLDialect;
import org.jooq.impl.DSL;

/** The jOOQ entry point over the Quarkus-managed Postgres data source. */
@ApplicationScoped
public class JooqProducer {

  @Produces
  @ApplicationScoped
  DSLContext dsl(AgroalDataSource dataSource) {
    return DSL.using(dataSource, SQLDialect.POSTGRES);
  }
}
