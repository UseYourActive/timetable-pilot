import { useEffect, useRef, useState } from 'react';
import { api, unwrap, type FilterOptions, type SheetQuery } from '../api/client';
import { describeError } from './errors';

const isEmpty = (query: SheetQuery) => Object.values(query).every((value) => value === undefined || value === '');

const read = (timetableId: string, query: SheetQuery) =>
  api
    .GET('/api/timetables/{timetableId}/filters', { params: { path: { timetableId }, query } })
    .then((r) => unwrap(r));

/**
 * The values the filters of a timetable offer: `options` narrowed by the chosen filters, `whole` those of the whole
 * timetable. `whole` is asked for once per timetable and stays while the filters change; without a chosen filter it
 * is the same answer, so the page does not ask twice. When it cannot be had it stays undefined, without an error.
 *
 * @param unscored true while a run has no first result: it has no classes yet, so both are read again once it has
 */
export function useFilterOptions(runId: string | undefined, query: SheetQuery, unscored = false) {
  const [options, setOptions] = useState<FilterOptions>();
  const [whole, setWhole] = useState<{ runId: string; options: FilterOptions }>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  /** For which timetable, and in which state, the whole list was asked last. */
  const asked = useRef<string>(undefined);

  // A new timetable has other values; the old ones must not be offered for it.
  useEffect(() => setOptions(undefined), [runId]);

  // The offered values shrink to those that still give a sheet with the filters already chosen.
  useEffect(() => {
    if (!runId) return;
    let current = true;
    setError(undefined);
    setLoading(true);
    const narrowed = read(runId, query);
    narrowed
      .then((o) => current && setOptions(o))
      .catch((e: unknown) => current && setError(describeError(e)))
      .finally(() => current && setLoading(false));

    const key = `${runId} ${unscored}`;
    if (asked.current !== key) {
      asked.current = key;
      // Not bound to `current`: a filter chosen before the answer must not lose it.
      (isEmpty(query) ? narrowed : read(runId, {}))
        .then((o) => asked.current === key && setWhole({ runId, options: o }))
        // design D8.1 exception: only the note about the data is missing, and the filters report their own failure.
        .catch(() => undefined);
    }
    return () => {
      current = false;
    };
  }, [runId, query, unscored]);

  return { options, whole: whole?.runId === runId ? whole?.options : undefined, error, loading };
}
