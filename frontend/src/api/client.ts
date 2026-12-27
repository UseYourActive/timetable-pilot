import createClient from 'openapi-fetch';
import type { components, paths } from './schema';

/** Typed client generated from timetable-api/src/main/openapi/openapi.yaml (npm run gen). */
export const api = createClient<paths>({ baseUrl: '' });

export type Schemas = components['schemas'];
export type DatasetSummary = Schemas['DatasetSummary'];
export type CourseProject = Schemas['CourseProject'];
export type TimetableStatus = Schemas['TimetableStatus'];
export type ConstraintViolation = Schemas['ConstraintViolation'];
export type ConstraintRule = Schemas['ConstraintRule'];
export type ConstraintLevel = Schemas['ConstraintLevel'];
export type FilterOptions = Schemas['FilterOptions'];
export type Sheet = Schemas['Sheet'];
export type SheetEntry = Schemas['SheetEntry'];
export type SheetCell = Schemas['SheetCell'];
export type TimeGrid = Schemas['TimeGrid'];
export type PerfokartaExport = Schemas['PerfokartaExport'];

/** Filters of the sheets and the HTML export. */
export interface SheetQuery {
  teacher?: string;
  specialty?: string;
  course?: number;
  group?: string;
  q?: string;
  studyForm?: string;
  academicYear?: string;
  department?: string;
  faculty?: string;
}

export type CalendarLink = Schemas['CalendarLink'];
export type StudentTimetable = Schemas['StudentTimetable'];

/** A call the server answered with an error; `status` is its HTTP status. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Throws the server's problem detail when a call failed. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error !== undefined || result.data === undefined) {
    const detail =
      typeof result.error === 'object' && result.error !== null && 'detail' in result.error
        ? String((result.error as { detail?: unknown }).detail)
        : `HTTP ${result.response.status}`;
    throw new ApiError(detail, result.response.status);
  }
  return result.data;
}

/** URL of the HTML export with the same filters as the view. */
export function exportUrl(timetableId: string, query: SheetQuery): string {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value));
  });
  const suffix = params.toString();
  return `/api/timetables/${timetableId}/export${suffix ? `?${suffix}` : ''}`;
}

export type TeacherAvailability = Schemas['TeacherAvailability'];
export type AvailabilitySlot = Schemas['AvailabilitySlot'];
