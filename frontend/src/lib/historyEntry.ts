/**
 * The entries the application adds to the history of the browser. Each has a number in its state, so `App` knows how
 * far a move went and can return from it (#565). The tabs (#568) and the filters of the search (#699) share the count.
 */
let current = 0;

/** The place of the present entry among those of the application; undefined when the browser made the entry. */
export function entryNumber(): number | undefined {
  const state = globalThis.history.state as { entry?: number } | null;
  return state?.entry;
}

/** The number of the entry whose page is on the screen; after a move it is the former one until `reachEntry`. */
export const currentEntry = () => current;

/** Takes the present entry of the browser as the one on the screen. */
export function reachEntry(number: number) {
  current = number;
}

/** Writes the number into the present entry and leaves its address. */
export function numberEntry(number: number) {
  globalThis.history.replaceState({ entry: number }, '');
}

/** Adds an entry after the present one; the entries "forward" are gone, as after a followed link. */
export function pushEntry(address: string) {
  current += 1;
  globalThis.history.pushState({ entry: current }, '', address);
}
