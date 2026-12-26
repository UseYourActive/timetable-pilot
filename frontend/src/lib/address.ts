import type { SheetQuery } from '../api/client';

/**
 * The filters of the public search that are kept in the address (`?specialty=…&course=2#search`),
 * so a link opens the same timetable. The faculty number is never one of them: it would end up in
 * the browser history and in shared links.
 */
export const ADDRESS_FILTERS = [
  'specialty',
  'course',
  'group',
  'teacher',
  'studyForm',
  'academicYear',
  'department',
  'faculty',
] as const;

export type AddressFilter = (typeof ADDRESS_FILTERS)[number];

/** The filters in a query string such as `?specialty=СИТ&course=2`; unknown and empty ones are left out. */
export function queryFromAddress(search: string): SheetQuery {
  const params = new URLSearchParams(search);
  const query: SheetQuery = {};
  for (const key of ADDRESS_FILTERS) {
    const value = params.get(key)?.trim();
    if (!value) continue;
    if (key === 'course') {
      const course = Number(value);
      // The contract allows courses 1 to 6; another value would only bring a 400 from the server.
      if (Number.isInteger(course) && course >= 1 && course <= 6) query.course = course;
    } else {
      query[key] = value;
    }
  }
  return query;
}

/** The query string of the filters, in a fixed order, with `?`; empty without a filter. */
export function addressFromQuery(query: SheetQuery): string {
  const params = new URLSearchParams();
  for (const key of ADDRESS_FILTERS) {
    const value = query[key];
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** True when at least one filter is chosen. */
export function hasFilter(query: SheetQuery): boolean {
  return ADDRESS_FILTERS.some((key) => query[key] !== undefined && query[key] !== '');
}
