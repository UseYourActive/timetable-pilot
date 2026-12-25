package bg.tuvarna.timetable.settings.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

/** Reads and writes {@link AppSettingRow}s by key. */
@ApplicationScoped
class AppSettingRepository implements PanacheRepositoryBase<AppSettingRow, String> {}
