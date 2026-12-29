/**
 * Says that a filter offers fewer values than the whole timetable has, because other filters narrow it (F11).
 * Undefined when nothing is hidden, when the filter itself has a value, or while one of the counts is not known.
 */
export function narrowedHint(offered: number | undefined, total: number | undefined, chosen: boolean): string | undefined {
  if (chosen || offered === undefined || total === undefined || offered >= total) return undefined;
  return `Показани са ${offered} от ${total} — ограничени от другите филтри`;
}

/** For the `sx` of a field: its helper text wraps under it and never makes it wider. */
export const WRAPPED_HINT = { '& .MuiFormHelperText-root': { boxSizing: 'border-box', width: 0, minWidth: '100%', mx: 0, px: 1 } };
