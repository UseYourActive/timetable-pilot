import { expect, type Page } from '@playwright/test';

/** The longest wait for a solver; a planning of a few seconds that takes longer is broken. */
export const PLAN_LIMIT_MS = 120_000;

interface Run {
  id: string;
  status: string;
  error?: string;
}

/** Reads a run until its solver has ended; one that is not SOLVED then is an error that names its status. */
export async function untilSolved<T extends Run>(what: string, started: T, read: (id: string) => Promise<T>): Promise<T> {
  const deadline = Date.now() + PLAN_LIMIT_MS;
  let run = started;
  while (run.status === 'SOLVING' && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    run = await read(run.id);
  }
  if (run.status !== 'SOLVED') {
    throw new Error(`The ${what} ${run.id} is ${run.status} after at most ${PLAN_LIMIT_MS / 1000} s: ${run.error ?? 'no error given'}`);
  }
  return run;
}

/**
 * Watches the calls of the page. The returned check fails when a route answered one under /api/: such an answer
 * came over no connection, so it has no server address.
 */
export function watchApi(page: Page): () => Promise<void> {
  const answers: Promise<{ call: string; real: boolean }>[] = [];
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (!pathname.startsWith('/api/')) return;
    const call = `${response.request().method()} ${pathname}`;
    answers.push(response.serverAddr().then((address) => ({ call, real: address !== null })));
  });
  return async () => {
    const all = await Promise.all(answers);
    expect(all.length, 'calls of the page under /api/').toBeGreaterThan(0);
    expect(all.filter((a) => !a.real).map((a) => a.call), 'calls under /api/ that a route answered').toEqual([]);
  };
}
