package bg.tuvarna.timetable.planning.entity;

import java.time.OffsetDateTime;
import org.jspecify.annotations.Nullable;

/**
 * The publication of a solved timetable: its state and who published or cancelled it, and when.
 *
 * @param state draft, published or cancelled
 * @param publishedAt when it was published, if it was
 * @param publishedBy who published it
 * @param cancelledAt when it was cancelled, if it was
 * @param cancelledBy who cancelled it
 */
public record PublicationState(
    Publication state,
    @Nullable OffsetDateTime publishedAt,
    @Nullable String publishedBy,
    @Nullable OffsetDateTime cancelledAt,
    @Nullable String cancelledBy) {

  /** A timetable just solved. */
  public static PublicationState draft() {
    return new PublicationState(Publication.DRAFT, null, null, null, null);
  }

  /** The state after publishing, recording who and when. */
  public PublicationState publish(String by, OffsetDateTime at) {
    return new PublicationState(
        Publication.next(state, Publication.Action.PUBLISH), at, by, cancelledAt, cancelledBy);
  }

  /** The state after cancelling, recording who and when; the publication is kept. */
  public PublicationState cancel(String by, OffsetDateTime at) {
    return new PublicationState(
        Publication.next(state, Publication.Action.CANCEL), publishedAt, publishedBy, at, by);
  }

  /** Whether everybody may see it. */
  public boolean isPublic() {
    return state == Publication.PUBLISHED;
  }
}
