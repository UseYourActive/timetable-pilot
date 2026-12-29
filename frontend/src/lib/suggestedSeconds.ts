/** Up to this many weekly classes the shortest time is enough: the sample (251) keeps every hard rule after 60 s (Q001). */
const SMALL_LESSONS = 300;
const SMALL_SECONDS = 60;

/** The weekly classes of the whole university, the largest data measured in Q001. */
const UNIVERSITY_LESSONS = 2437;
/** "Recommended time" for the whole university in docs/quality/Q001-solver-quality.md; change both together. */
const UNIVERSITY_SECONDS = 1800;

/** The longest `timeLimitSeconds` of the contract. */
const MAX_SECONDS = 3600;

/**
 * A time limit that fits the number of weekly classes: a straight line between the two measured sizes,
 * in whole minutes.
 */
export function suggestedSeconds(lessons: number): number {
  const above = Math.max(0, lessons - SMALL_LESSONS);
  const seconds =
    SMALL_SECONDS + (above * (UNIVERSITY_SECONDS - SMALL_SECONDS)) / (UNIVERSITY_LESSONS - SMALL_LESSONS);
  return Math.min(MAX_SECONDS, Math.ceil(seconds / 60) * 60);
}
