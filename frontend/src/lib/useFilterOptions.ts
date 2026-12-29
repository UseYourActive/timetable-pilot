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
  // Both with their timetable: an answer can still come after another one is drawn, before its effects run (#518).
  const [options, setOptions] = useState<{ runId: string; options: FilterOptions }>();
  const [whole, setWhole] = useState<{ runId: string; options: FilterOptions }>();
  // What is asked for, a new object for every change: also a return to a former timetable is a new request.
  const [request, setRequest] = useState({ runId, query, unscored });
  if (request.runId !== runId || request.query !== query || request.unscored !== unscored) {
    setRequest({ runId, query, unscored });
    // Also a return to a former timetable waits for its new values.
    if (request.runId !== runId) setOptions(undefined);
  }
  /** The last request that has ended; while it is not the present one, the values are loading. */
  const [ended, setEnded] = useState<{ request: typeof request; error?: string }>();
  /** For which timetable, and in which state, the whole list was asked last. */
  const asked = useRef<string>(undefined);

  // The offered values shrink to those that still give a sheet with the filters already chosen.
  useEffect(() => {
    const { runId, query, unscored } = request;
    if (!runId) return;
    let current = true;
    const narrowed = read(runId, query);
    narrowed
      .then((o) => {
        if (!current) return;
        setOptions({ runId, options: o });
        setEnded({ request });
      })
      .catch((e: unknown) => current && setEnded({ request, error: describeError(e) }));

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
  }, [request]);

  const done = ended?.request === request;
  return {
    options: options?.runId === runId ? options?.options : undefined,
    whole: whole?.runId === runId ? whole?.options : undefined,
    error: done ? ended.error : undefined,
    loading: !!runId && !done,
  };
}
