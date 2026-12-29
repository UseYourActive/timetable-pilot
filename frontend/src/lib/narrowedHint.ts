/**
 * Says that a filter offers fewer values than the whole timetable has, because other filters narrow it (F11).
 * Undefined when nothing is hidden, when the filter itself has a value, or while one of the counts is not known.
 */
export function narrowedHint(offered: number | undefined, total: number | undefined, chosen: boolean): string | undefined {
  if (chosen || offered === undefined || total === undefined || offered >= total) return undefined;
  return `Показани са ${offered} от ${total} — ограничени от другите филтри`;
}

/**
 * For the `sx` of a field: beside other fields its helper text wraps under it and does not make it wider. Not on a
 * phone, where the field fills the row anyway: there the browser would keep the height of one word a line, a large gap.
 */
export const WRAPPED_HINT = { '& .MuiFormHelperText-root': { contain: { md: 'inline-size' } } };
