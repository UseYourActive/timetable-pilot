import createClient from 'openapi-fetch';
import type { components, paths } from './schema';

/** Typed client generated from timetable-api/src/main/openapi/openapi.yaml (npm run gen). */
export const api = createClient<paths>({ baseUrl: '' });

export type Schemas = components['schemas'];
export type DatasetSummary = Schemas['DatasetSummary'];
export type CourseProject = Schemas['CourseProject'];
export type TimetableStatus = Schemas['TimetableStatus'];
export type ClassMatches = Schemas['ClassMatches'];
export type ConstraintViolation = Schemas['ConstraintViolation'];
export type IgnoredWish = Schemas['IgnoredWish'];
export type ExamWeeklyCheck = Schemas['ExamWeeklyCheck'];
export type ConstraintRule = Schemas['ConstraintRule'];
export type ConstraintLevel = Schemas['ConstraintLevel'];
export type FilterOptions = Schemas['FilterOptions'];
export type Sheet = Schemas['Sheet'];
export type SheetEntry = Schemas['SheetEntry'];
export type SheetCell = Schemas['SheetCell'];
export type RoomOption = Schemas['RoomOption'];
export type LessonRoom = Schemas['LessonRoom'];
export type TimeGrid = Schemas['TimeGrid'];
export type Term = Schemas['Term'];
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

/** Filters of the HTML export of an exam schedule, written as in its exams. */
export interface ExamExportQuery {
  group?: string;
  teacher?: string;
}

export type LessonCancellation = Schemas['LessonCancellation'];
export type CalendarLink = Schemas['CalendarLink'];
export type StudentExam = Schemas['StudentExam'];
export type StudentExams = Schemas['StudentExams'];
export type StudentTimetable = Schemas['StudentTimetable'];

/**
 * A call the server answered with an error; `status` is its HTTP status and `requestId` the number
 * under which the server logged the request.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The format the server gives its request numbers (`RequestNumber`); anything else is not shown. */
const REQUEST_NUMBER = /^[A-Za-z0-9._-]{8,64}$/;

function requestNumber(response: Response): string | undefined {
  const value = response.headers.get('X-Request-Id');
  return value !== null && REQUEST_NUMBER.test(value) ? value : undefined;
}

/** Throws the server's problem detail, with the request number, when a call failed. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error !== undefined || result.data === undefined) {
    const detail =
      typeof result.error === 'object' && result.error !== null && 'detail' in result.error
        ? String((result.error as { detail?: unknown }).detail)
        : `HTTP ${result.response.status}`;
    throw new ApiError(detail, result.response.status, requestNumber(result.response));
  }
  return result.data;
}

/** The filters of the view that are set; empty ones are left out of the export request. */
export function exportQuery<T extends SheetQuery | ExamExportQuery>(query: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== ''),
  ) as Partial<T>;
}

const htmlBlob = (html: string) => new Blob([html], { type: 'text/html;charset=utf-8' });

/**
 * Loads the HTML export (F12) through `api`, so the login token travels with it and staff can
 * check a draft before publishing; visitors still get published timetables without a token.
 */
export async function exportHtml(timetableId: string, query: SheetQuery): Promise<Blob> {
  const html = unwrap(
    await api.GET('/api/timetables/{timetableId}/export', {
      params: { path: { timetableId }, query: exportQuery(query) },
      parseAs: 'text',
    }),
  );
  return htmlBlob(html);
}

/** Loads the HTML export of an exam schedule (F12), with the login token like `exportHtml`. */
export async function exportExamHtml(examScheduleId: string, query: ExamExportQuery): Promise<Blob> {
  const html = unwrap(
    await api.GET('/api/exam-schedules/{examScheduleId}/export', {
      params: { path: { examScheduleId }, query: exportQuery(query) },
      parseAs: 'text',
    }),
  );
  return htmlBlob(html);
}

export type TeacherAvailability = Schemas['TeacherAvailability'];
export type AvailabilitySlot = Schemas['AvailabilitySlot'];
export type TeacherWeeklyCommitments = Schemas['TeacherWeeklyCommitments'];
export type WeeklyCommitment = Schemas['WeeklyCommitment'];

export type ExamProposal = Schemas['ExamProposal'];
export type ExamPlaces = Schemas['ExamPlaces'];
export type ExamMoveRequest = Schemas['ExamMoveRequest'];
export type MoveResult = Schemas['MoveResult'];
export type RuleChange = Schemas['RuleChange'];
