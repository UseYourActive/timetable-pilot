package bg.tuvarna.timetable.students.control;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

/** Reads and writes {@link StudentRow}s by faculty number. */
@ApplicationScoped
class StudentRepository implements PanacheRepositoryBase<StudentRow, String> {}
