import type { FullConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DatasetSummary, TimetableStatus } from '../src/api/client';

const TOKEN_FILE = fileURLToPath(new URL('../../.run/staff-token', import.meta.url));
const SETUP = 'node tools/workspace/setup.mjs --frontend';
const DATASET = 'ai-sit.json';
/** The sample is planned for a few seconds; it may keep some hard rules broken, which the search does not mind. */
const PLAN_SECONDS = 5;
const PLAN_LIMIT_MS = 120_000;
/** One call; a server that is away must be reported within 30 s, not by a timeout of each test. */
const CALL_LIMIT_MS = 10_000;

function staffToken(): string {
  if (process.env.E2E_STAFF_TOKEN) return process.env.E2E_STAFF_TOKEN;
  try {
    return readFileSync(TOKEN_FILE, 'utf8').trim();
  } catch (cause) {
    throw new Error(`No staff token to plan a timetable with: set E2E_STAFF_TOKEN or run ${SETUP}`, { cause });
  }
}

/** Publishes a timetable of the sample for the public search, unless one is published already. */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const base = config.projects[0].use.baseURL ?? '';

  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `${base}${path}`;
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(CALL_LIMIT_MS) });
    } catch (cause) {
      throw new Error(`No answer from ${url}. Start the server and the client with: ${SETUP}`, { cause });
    }
    // The dev server answers for a stopped server with a bare 5xx.
    if (response.status >= 500) {
      throw new Error(`${url} answered ${response.status}: is the server running? Start it with: ${SETUP}`);
    }
    if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${url} answered ${response.status}: ${await response.text()}`);
    return (await response.json()) as T;
  }

  const published = (await call<TimetableStatus[]>('/api/timetables')).find((t) => t.publication === 'PUBLISHED');
  if (published) {
    console.log(`Global setup: reusing the published timetable ${published.id}`);
    return;
  }

  const headers = { authorization: `Bearer ${staffToken()}`, 'content-type': 'application/json' };
  const dataset = (await call<DatasetSummary[]>('/api/datasets', { headers })).find((d) => d.name === DATASET);
  if (!dataset) throw new Error(`The server at ${base} has no dataset ${DATASET}. Import it with: ${SETUP}`);

  let run = await call<TimetableStatus>('/api/timetables', {
    method: 'POST',
    headers,
    body: JSON.stringify({ datasetId: dataset.id, timeLimitSeconds: PLAN_SECONDS }),
  });
  const deadline = Date.now() + PLAN_LIMIT_MS;
  while (run.status === 'SOLVING' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    run = await call<TimetableStatus>(`/api/timetables/${run.id}`, { headers });
  }
  if (run.status !== 'SOLVED') {
    throw new Error(`The timetable ${run.id} is ${run.status} after at most ${PLAN_LIMIT_MS / 1000} s: ${run.error ?? 'no error given'}`);
  }
  await call(`/api/timetables/${run.id}/publish`, { method: 'POST', headers });
  console.log(`Global setup: planned and published the timetable ${run.id}`);
}
