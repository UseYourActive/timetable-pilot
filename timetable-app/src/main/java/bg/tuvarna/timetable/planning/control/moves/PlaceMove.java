package bg.tuvarna.timetable.planning.control.moves;

import ai.timefold.solver.core.api.score.director.ScoreDirector;
import ai.timefold.solver.core.impl.heuristic.move.AbstractMove;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.List;
import java.util.Objects;

/**
 * One step of the search that gives one or two classes a time and a room at once (#597). With a
 * change of only the time, the class usually meets another class in its old room, so the step makes
 * the score worse and is lost.
 */
final class PlaceMove extends AbstractMove<Timetable> {

  /** The new place of one class. */
  record Place(Lesson lesson, Timeslot timeslot, Room room) {

    boolean isNew() {
      return !timeslot.equals(lesson.getTimeslot()) || !room.equals(lesson.getRoom());
    }
  }

  private final List<Place> places;

  PlaceMove(List<Place> places) {
    this.places = List.copyOf(places);
  }

  List<Place> places() {
    return places;
  }

  @Override
  public boolean isMoveDoable(ScoreDirector<Timetable> director) {
    return places.stream().anyMatch(Place::isNew);
  }

  @Override
  protected void doMoveOnGenuineVariables(ScoreDirector<Timetable> director) {
    for (Place place : places) {
      Lesson lesson = place.lesson();
      if (!place.timeslot().equals(lesson.getTimeslot())) {
        director.beforeVariableChanged(lesson, "timeslot");
        lesson.setTimeslot(place.timeslot());
        director.afterVariableChanged(lesson, "timeslot");
      }
      if (!place.room().equals(lesson.getRoom())) {
        director.beforeVariableChanged(lesson, "room");
        lesson.setRoom(place.room());
        director.afterVariableChanged(lesson, "room");
      }
    }
  }

  @Override
  public PlaceMove rebase(ScoreDirector<Timetable> director) {
    return new PlaceMove(
        places.stream()
            .map(
                place ->
                    new Place(
                        Objects.requireNonNull(director.lookUpWorkingObject(place.lesson())),
                        place.timeslot(),
                        place.room()))
            .toList());
  }

  @Override
  public List<Lesson> getPlanningEntities() {
    return places.stream().map(Place::lesson).toList();
  }

  @Override
  public List<Object> getPlanningValues() {
    return places.stream()
        .<Object>mapMulti(
            (place, values) -> {
              values.accept(place.timeslot());
              values.accept(place.room());
            })
        .toList();
  }

  @Override
  public boolean equals(Object other) {
    return other instanceof PlaceMove move && places.equals(move.places);
  }

  @Override
  public int hashCode() {
    return places.hashCode();
  }

  @Override
  public String toString() {
    return places.toString();
  }
}
