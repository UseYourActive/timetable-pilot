package bg.tuvarna.timetable.planning.boundary;

import static bg.tuvarna.timetable.commons.boundary.Roles.ADMIN;
import static bg.tuvarna.timetable.commons.boundary.Roles.STAFF;

import bg.tuvarna.timetable.api.TeachersApi;
import bg.tuvarna.timetable.api.model.AvailabilitySlot;
import bg.tuvarna.timetable.api.model.TeacherAvailability;
import bg.tuvarna.timetable.datasets.control.DatasetService;
import bg.tuvarna.timetable.planning.control.AvailabilityStore;
import bg.tuvarna.timetable.planning.entity.Availability;
import bg.tuvarna.timetable.planning.entity.Teacher;
import jakarta.annotation.security.RolesAllowed;
import java.time.DayOfWeek;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** When teachers cannot or would like to teach (F6), entered by staff. */
@RolesAllowed({STAFF, ADMIN})
public class TeachersResource implements TeachersApi {

  private final AvailabilityStore store;
  private final DatasetService datasets;

  public TeachersResource(AvailabilityStore store, DatasetService datasets) {
    this.store = store;
    this.datasets = datasets;
  }

  @Override
  public List<TeacherAvailability> listTeacherAvailability() {
    Map<String, List<bg.tuvarna.timetable.planning.entity.AvailabilitySlot>> byName =
        new TreeMap<>();
    datasets.list().stream()
        .findFirst()
        .flatMap(newest -> datasets.load(newest.id()))
        .ifPresent(result ->
            result.teachers().stream()
                .map(Teacher::name)
                .forEach(name -> byName.put(name, List.of())));
    byName.putAll(store.all());
    return byName.entrySet().stream().map(e -> dto(e.getKey(), e.getValue())).toList();
  }

  @Override
  public TeacherAvailability updateTeacherAvailability(TeacherAvailability body) {
    List<bg.tuvarna.timetable.planning.entity.AvailabilitySlot> slots =
        body.getSlots().stream()
            .map(slot ->
                new bg.tuvarna.timetable.planning.entity.AvailabilitySlot(
                    DayOfWeek.valueOf(slot.getDay().value()),
                    slot.getHour(),
                    Availability.valueOf(slot.getKind().value())))
            .toList();
    String name = body.getTeacher().trim();
    return dto(name, store.replace(name, slots));
  }

  private static TeacherAvailability dto(
      String name, List<bg.tuvarna.timetable.planning.entity.AvailabilitySlot> slots) {
    return new TeacherAvailability()
        .teacher(name)
        .slots(
            slots.stream()
                .map(slot ->
                    new AvailabilitySlot()
                        .day(AvailabilitySlot.DayEnum.fromValue(slot.day().name()))
                        .hour(slot.hour())
                        .kind(AvailabilitySlot.KindEnum.fromValue(slot.kind().name())))
                .toList());
  }
}
