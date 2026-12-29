package bg.tuvarna.timetable.planning.control.moves;

import ai.timefold.solver.core.api.score.director.ScoreDirector;
import ai.timefold.solver.core.impl.heuristic.selector.move.factory.MoveIteratorFactory;
import bg.tuvarna.timetable.planning.control.moves.PlaceMove.Place;
import bg.tuvarna.timetable.planning.entity.Lesson;
import bg.tuvarna.timetable.planning.entity.Room;
import bg.tuvarna.timetable.planning.entity.StudentGroup;
import bg.tuvarna.timetable.planning.entity.Teacher;
import bg.tuvarna.timetable.planning.entity.Timeslot;
import bg.tuvarna.timetable.planning.entity.Timetable;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import org.jspecify.annotations.Nullable;

/**
 * Moves that close gaps (#597): a class goes before or after another class of the same subgroup or
 * teacher, or the two change their times. Each class keeps its room when that is free at the new
 * time and gets a free one otherwise.
 *
 * <p>A target at which the teacher or a subgroup already has a third class is not proposed; the
 * general moves of {@code solverConfig.xml} still reach it. The two new places of an exchange are
 * not checked against each other: classes of different length can overlap afterwards, even in one
 * room, and the conflict rules penalise that. Pinned classes are never moved, and a class only gets
 * a time and a room from its own candidates.
 */
public final class NextToMoveFactory implements MoveIteratorFactory<Timetable, PlaceMove> {

  /** Targets tried for one move before the iterator returns a move that changes nothing. */
  private static final int TRIES = 20;

  private @Nullable Neighbours neighbours;

  @Override
  public void phaseStarted(ScoreDirector<Timetable> director) {
    neighbours = new Neighbours(director.getWorkingSolution());
  }

  @Override
  public void phaseEnded(ScoreDirector<Timetable> director) {
    neighbours = null;
  }

  @Override
  public long getSize(ScoreDirector<Timetable> director) {
    return neighbours(director).size();
  }

  @Override
  public Iterator<PlaceMove> createOriginalMoveIterator(ScoreDirector<Timetable> director) {
    throw new UnsupportedOperationException("Only random selection is supported");
  }

  @Override
  public Iterator<PlaceMove> createRandomMoveIterator(
      ScoreDirector<Timetable> director, Random random) {
    Neighbours current = neighbours(director);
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

  private Neighbours neighbours(ScoreDirector<Timetable> director) {
    Neighbours current = neighbours;
    if (current == null || current.timetable != director.getWorkingSolution()) {
      current = new Neighbours(director.getWorkingSolution());
      neighbours = current;
    }
    return current;
  }

  /** The classes that share a teacher or a subgroup; fixed during a run, unlike their places. */
  private static final class Neighbours {

    private final Timetable timetable;
    private final List<Lesson> all;
    private final List<Lesson> movable;
    private final Map<Lesson, List<Lesson>> related = new HashMap<>();
    private final Map<Lesson, Set<Timeslot>> times = new HashMap<>();

    Neighbours(Timetable timetable) {
      this.timetable = timetable;
      this.all = timetable.getLessons();
      Map<Teacher, List<Lesson>> byTeacher = new HashMap<>();
      Map<StudentGroup, List<Lesson>> byGroup = new HashMap<>();
      for (Lesson lesson : all) {
        byTeacher.computeIfAbsent(lesson.getTeacher(), t -> new ArrayList<>()).add(lesson);
        lesson
            .getGroups()
            .forEach(group -> byGroup.computeIfAbsent(group, g -> new ArrayList<>()).add(lesson));
      }
      for (Lesson lesson : all) {
        Set<Lesson> mine = new LinkedHashSet<>(byTeacher.get(lesson.getTeacher()));
        lesson.getGroups().forEach(group -> mine.addAll(byGroup.get(group)));
        mine.remove(lesson);
        related.put(lesson, List.copyOf(mine));
        times.put(lesson, new HashSet<>(lesson.getCandidateTimeslots()));
      }
      this.movable =
          all.stream()
              .filter(
                  l -> !l.isPinned() && !related(l).isEmpty() && !l.getCandidateRooms().isEmpty())
              .toList();
    }

    long size() {
      return movable.stream().mapToLong(lesson -> 4L * related(lesson).size()).sum();
    }

    private List<Lesson> related(Lesson lesson) {
      return related.getOrDefault(lesson, List.of());
    }

    private boolean canUse(Lesson lesson, Timeslot time) {
      return times.getOrDefault(lesson, Set.of()).contains(time);
    }

    PlaceMove next(Random random) {
      for (int i = 0; i < TRIES; i++) {
        Lesson lesson = movable.get(random.nextInt(movable.size()));
        List<Lesson> others = related(lesson);
        Lesson other = others.get(random.nextInt(others.size()));
        PlaceMove move =
            random.nextInt(4) == 0
                ? exchange(lesson, other, random)
                : nextTo(lesson, other, random);
        if (move != null) {
          return move;
        }
      }
      return new PlaceMove(List.of());
    }

    private @Nullable PlaceMove nextTo(Lesson lesson, Lesson other, Random random) {
      Timeslot there = other.getTimeslot();
      if (there == null) {
        return null;
      }
      boolean after = random.nextBoolean();
      int start =
          after ? there.startHour() + other.getHours() : there.startHour() - lesson.getHours();
      Timeslot time = new Timeslot(there.day(), start, there.date());
      if (!canUse(lesson, time)) {
        // Classes start with a period, so beside a class of three hours one hour stays free.
        time = new Timeslot(there.day(), after ? start + 1 : start - 1, there.date());
      }
      Place place = place(lesson, time, lesson, random);
      return place == null ? null : new PlaceMove(List.of(place));
    }

    private @Nullable PlaceMove exchange(Lesson lesson, Lesson other, Random random) {
      Timeslot here = lesson.getTimeslot();
      Timeslot there = other.getTimeslot();
      if (here == null || there == null || other.isPinned()) {
        return null;
      }
      Place first = place(lesson, there, other, random);
      Place second = first == null ? null : place(other, here, lesson, random);
      return first == null || second == null ? null : new PlaceMove(List.of(first, second));
    }

    /**
     * The class at that time in a free room; null when the time is not allowed or not free. The
     * {@code leaving} class is ignored, because an exchange moves it away.
     */
    private @Nullable Place place(Lesson lesson, Timeslot time, Lesson leaving, Random random) {
      if (time.equals(lesson.getTimeslot()) || !canUse(lesson, time)) {
        return null;
      }
      for (Lesson other : related(lesson)) {
        if (other != leaving && meets(lesson, time, other)) {
          return null;
        }
      }
      Room room = freeRoom(lesson, time, leaving, random);
      return room == null ? null : new Place(lesson, time, room);
    }

    private @Nullable Room freeRoom(Lesson lesson, Timeslot time, Lesson leaving, Random random) {
      Set<Room> taken = new HashSet<>();
      for (Lesson other : all) {
        Room room = other.getRoom();
        if (room != null
            && other != lesson
            && other != leaving
            && !room.isShared()
            && meets(lesson, time, other)) {
          taken.add(room);
        }
      }
      Room now = lesson.getRoom();
      if (now != null && !taken.contains(now)) {
        return now;
      }
      List<Room> candidates = lesson.getCandidateRooms();
      int first = random.nextInt(candidates.size());
      for (int i = 0; i < candidates.size(); i++) {
        Room room = candidates.get((first + i) % candidates.size());
        if (!taken.contains(room)) {
          return room;
        }
      }
      return null;
    }

    /** True when the class would meet the other one if it was at that time. */
    private static boolean meets(Lesson lesson, Timeslot time, Lesson other) {
      Timeslot there = other.getTimeslot();
      return there != null
          && time.startHour() < there.startHour() + other.getHours()
          && there.startHour() < time.startHour() + lesson.getHours()
          && time.sameCalendarDay(there)
          && (time.isDated() || there.isDated() || lesson.getWeeks().overlaps(other.getWeeks()));
    }
  }
}
