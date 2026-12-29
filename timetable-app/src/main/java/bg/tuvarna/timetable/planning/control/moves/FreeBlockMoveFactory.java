package bg.tuvarna.timetable.planning.control.moves;

import ai.timefold.solver.core.api.score.director.ScoreDirector;
import ai.timefold.solver.core.impl.heuristic.selector.move.factory.MoveIteratorFactory;
import bg.tuvarna.timetable.planning.control.moves.PlaceMove.Place;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.TermCalendar;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/**
 * Moves for a teacher who is short of part-time blocks (#852): a part-time class that meets another
 * class of its teacher or subgroups, or a blocked time, goes to another block, and the weekly
 * classes that stand there get another free time in the same step.
 *
 * <p>In two steps the first one only costs: the weekly class leaves a good place, and the block it
 * frees is not used yet. A short late acceptance refuses that. Without part-time classes there is
 * no such move. Pinned classes are never moved, and a class only gets a time and a room from its
 * own candidates.
 */
public final class FreeBlockMoveFactory implements MoveIteratorFactory<Timetable, PlaceMove> {

  /** Blocks tried for one move before the iterator returns a move that changes nothing. */
  private static final int TRIES = 20;

  /** Weekly classes that may leave one block: a session of three hours meets at most a few. */
  private static final int MOST_LEAVING = 2;

  private @Nullable Sessions sessions;

  @Override
  public void phaseStarted(ScoreDirector<Timetable> director) {
    sessions = new Sessions(director.getWorkingSolution());
  }

  @Override
  public void phaseEnded(ScoreDirector<Timetable> director) {
    sessions = null;
  }

  @Override
  public long getSize(ScoreDirector<Timetable> director) {
    return sessions(director).size();
  }

  @Override
  public Iterator<PlaceMove> createOriginalMoveIterator(ScoreDirector<Timetable> director) {
    throw new UnsupportedOperationException("Only random selection is supported");
  }

  @Override
  public Iterator<PlaceMove> createRandomMoveIterator(
      ScoreDirector<Timetable> director, Random random) {
    Sessions current = sessions(director);
    if (current.movable.isEmpty()) {
      return Collections.emptyIterator();
    }
    return new Iterator<>() {
      @Override
      public boolean hasNext() {
        return true;
      }

      @Override
      public PlaceMove next() {
        return current.next(random);
      }
    };
  }

  private Sessions sessions(ScoreDirector<Timetable> director) {
    Sessions current = sessions;
    if (current == null || current.timetable != director.getWorkingSolution()) {
      current = new Sessions(director.getWorkingSolution());
      sessions = current;
    }
    return current;
  }

  /** The part-time classes and who they share a teacher or subgroup with; fixed during a run. */
  private static final class Sessions {

    private final Timetable timetable;
    private final List<Lesson> movable;
    private final Map<Lesson, List<Lesson>> related = new HashMap<>();

    Sessions(Timetable timetable) {
      this.timetable = timetable;
      this.movable =
          timetable.getLessons().stream()
              .filter(lesson ->
                  !lesson.isPinned()
                      && !lesson.getCandidateRooms().isEmpty()
                      && lesson.getCandidateTimeslots().stream().anyMatch(Timeslot::isDated))
              .toList();
    }

    long size() {
      return movable.stream().mapToLong(lesson -> lesson.getCandidateTimeslots().size()).sum();
    }

    private List<Lesson> related(Lesson lesson) {
      return related.computeIfAbsent(
          lesson,
          mine ->
              timetable.getLessons().stream()
                  .filter(other ->
                      other != mine
                          && (other.getTeacher().id().equals(mine.getTeacher().id())
                              || other.sharesGroupWith(mine)))
                  .toList());
    }

    PlaceMove next(Random random) {
      for (int i = 0; i < TRIES; i++) {
        Lesson session = movable.get(random.nextInt(movable.size()));
        if (isInTheWay(session)) {
          PlaceMove move = intoBlock(session, any(session.getCandidateTimeslots(), random), random);
          if (move != null) {
            return move;
          }
        }
      }
      return new PlaceMove(List.of());
    }

    /** True for a class without a time, at a blocked time, or that meets a class it must not. */
    private boolean isInTheWay(Lesson session) {
      Timeslot now = session.getTimeslot();
      return now == null
          || isBlocked(session, now)
          || related(session).stream()
              .anyMatch(other -> clash(session, now, other, other.getTimeslot()));
    }

    private @Nullable PlaceMove intoBlock(Lesson session, Timeslot block, Random random) {
      if (block.equals(session.getTimeslot()) || isBlocked(session, block)) {
        return null;
      }
      List<Lesson> leaving = new ArrayList<>();
      for (Lesson other : related(session)) {
        if (clash(session, block, other, other.getTimeslot())) {
          if (other.isPinned() || other.slot().isDated() || leaving.size() == MOST_LEAVING) {
            return null;
          }
          leaving.add(other);
        }
      }
      Map<Lesson, Place> places = new HashMap<>();
      List<Place> move = new ArrayList<>();
      Room room = freeRoom(session, block, places, leaving, random);
      if (room == null) {
        return null;
      }
      add(new Place(session, block, room), places, move);
      for (Lesson weekly : leaving) {
        Place place = elsewhere(weekly, places, leaving, random);
        if (place == null) {
          return null;
        }
        add(place, places, move);
      }
      return new PlaceMove(move);
    }

    private static void add(Place place, Map<Lesson, Place> places, List<Place> move) {
      places.put(place.lesson(), place);
      move.add(place);
    }

    /** A free time and room of a weekly class, starting the search at a random time. */
    private @Nullable Place elsewhere(
        Lesson weekly, Map<Lesson, Place> places, List<Lesson> leaving, Random random) {
      List<Timeslot> times = weekly.getCandidateTimeslots();
      int first = random.nextInt(times.size());
      for (int i = 0; i < times.size(); i++) {
        Timeslot time = times.get((first + i) % times.size());
        if (!time.equals(weekly.getTimeslot())
            && !isBlocked(weekly, time)
            && related(weekly).stream()
                .noneMatch(other -> clash(weekly, time, other, timeOf(other, places, leaving)))) {
          Room room = freeRoom(weekly, time, places, leaving, random);
          if (room != null) {
            return new Place(weekly, time, room);
          }
        }
      }
      return null;
    }

    private @Nullable Room freeRoom(
        Lesson lesson,
        Timeslot time,
        Map<Lesson, Place> places,
        List<Lesson> leaving,
        Random random) {
      Set<Room> taken = new HashSet<>();
      for (Lesson other : timetable.getLessons()) {
        Place moved = places.get(other);
        Room room = moved == null ? other.getRoom() : moved.room();
        if (other != lesson
            && room != null
            && !room.isShared()
            && clash(lesson, time, other, timeOf(other, places, leaving))) {
          taken.add(room);
        }
      }
      Room now = lesson.getRoom();
      if (now != null && !taken.contains(now)) {
        return now;
      }
      List<Room> free =
          lesson.getCandidateRooms().stream().filter(room -> !taken.contains(room)).toList();
      return free.isEmpty() ? null : any(free, random);
    }

    /** Where a class is after the move; null while a class that leaves has no new place yet. */
    private static @Nullable Timeslot timeOf(
        Lesson lesson, Map<Lesson, Place> places, List<Lesson> leaving) {
      Place moved = places.get(lesson);
      if (moved != null) {
        return moved.timeslot();
      }
      return leaving.contains(lesson) ? null : lesson.getTimeslot();
    }

    private static <T> T any(List<T> values, Random random) {
      return values.get(random.nextInt(values.size()));
    }

    /** True when the teacher has a commitment or an absence then (R11). */
    private static boolean isBlocked(Lesson lesson, Timeslot time) {
      Teacher teacher = lesson.getTeacher();
      LocalDate date = time.date();
      LocalDate termStart = lesson.getTermStart();
      if (date != null && teacher.isAbsent(date, time.startHour(), lesson.getHours())) {
        return true;
      }
      boolean inTerm = date == null || termStart == null || TermCalendar.week(termStart, date) >= 1;
      return inTerm && teacher.isBlocked(time.day(), time.startHour(), lesson.getHours());
    }

    /** {@link Lesson#clashesWith} for times that the classes do not have yet. */
    private static boolean clash(
        Lesson lesson, Timeslot time, Lesson other, @Nullable Timeslot there) {
      if (there == null
          || time.startHour() >= there.startHour() + other.getHours()
          || there.startHour() >= time.startHour() + lesson.getHours()
          || !time.sameCalendarDay(there)) {
        return false;
      }
      LocalDate mine = time.date();
      LocalDate theirs = there.date();
      if (mine != null && theirs != null) {
        return true;
      }
      if (mine != null) {
        return runsOn(mine, lesson.getTermStart(), other);
      }
      if (theirs != null) {
        return runsOn(theirs, other.getTermStart(), lesson);
      }
      return lesson.getWeeks().overlaps(other.getWeeks());
    }

    private static boolean runsOn(LocalDate date, @Nullable LocalDate termStart, Lesson weekly) {
      if (termStart == null) {
        return true;
      }
      int week = TermCalendar.week(termStart, date);
      return week >= 1 && weekly.getWeeks().contains(week);
    }
  }
}
