import { afterEach, describe, expect, it, vi } from 'vitest';
import { authApi, login, resetSession } from '../auth/session';
import { ApiError, exportExamHtml, exportHtml, unwrap } from './client';

// The client resolves '/api/…' against the page in a browser; Node's Request needs an absolute URL.
// Hoisted, so `api` is created with this Request when the modules below load.
// `fetch` is taken when `api` is created as well, so it goes to `network`, which each test sets.
const network = vi.hoisted(() => {
  const Base = globalThis.Request;
  globalThis.Request = class extends Base {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === 'string' && input.startsWith('/') ? new URL(input, 'http://localhost') : input, init);
    }
  };
  const mock = { respond: (_: Request): Response => new Response(null, { status: 599 }) };
  globalThis.fetch = (input: RequestInfo | URL) => Promise.resolve(mock.respond(input as Request));
  return mock;
});

const RUN = '11111111-1111-1111-1111-111111111111';

/** Mocks the network under `api`, so the real `bearer` middleware of the session runs. */
function mockFetch(response: () => Response) {
  const requests: Request[] = [];
  network.respond = (request) => {
    requests.push(request);
    return response();
  };
  return requests;
}

const html = () => new Response('<html>разпис</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });

describe('exportHtml (#356)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetSession('visitor');
  });

  it('sends the login token with the export request of a signed-in planner', async () => {
    resetSession('visitor');
    vi.spyOn(authApi, 'POST').mockResolvedValue({
      data: { accessToken: 'a.b.c', expiresIn: 300, roles: ['staff'] },
      error: undefined,
      response: new Response(),
    });
    await login('planner', 'secret');
    const requests = mockFetch(html);

    const blob = await exportHtml(RUN, { specialty: 'СИТ', course: 2, q: '' });

    expect(requests).toHaveLength(1);
    const url = new URL(requests[0].url, 'http://localhost');
    expect(url.pathname).toBe(`/api/timetables/${RUN}/export`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ specialty: 'СИТ', course: '2' });
    expect(requests[0].headers.get('Authorization')).toBe('Bearer a.b.c');
    expect(blob.type).toMatch(/^text\/html/);
    expect(await blob.text()).toBe('<html>разпис</html>');
  });

  it('lets a visitor export a published timetable without a token', async () => {
    resetSession('visitor');
    const requests = mockFetch(html);

    const blob = await exportHtml(RUN, {});

    expect(requests).toHaveLength(1);
    expect(requests[0].headers.has('Authorization')).toBe(false);
    expect(await blob.text()).toBe('<html>разпис</html>');
  });

  it('rejects with the status when the server refuses a draft', async () => {
    resetSession('visitor');
    mockFetch(
      () =>
        new Response(JSON.stringify({ detail: 'Непубликуваните разписи са само за служители', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
    );

    await expect(exportHtml(RUN, {})).rejects.toMatchObject({ name: 'ApiError', status: 401 });
  });
});

describe('exportExamHtml (#954)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetSession('visitor');
  });

  it('sends the login token with the export request of a signed-in planner', async () => {
    resetSession('visitor');
    vi.spyOn(authApi, 'POST').mockResolvedValue({
      data: { accessToken: 'a.b.c', expiresIn: 300, roles: ['staff'] },
      error: undefined,
      response: new Response(),
    });
    await login('planner', 'secret');
    const requests = mockFetch(html);

    const blob = await exportExamHtml(RUN, {});

    expect(requests).toHaveLength(1);
    expect(requests[0].headers.get('Authorization')).toBe('Bearer a.b.c');
    expect(blob.type).toMatch(/^text\/html/);
    expect(await blob.text()).toBe('<html>разпис</html>');
  });

  it.each([
    ['no filter', {}, {}],
    ['filters that are not set', { group: undefined, teacher: '' }, {}],
    ['a group', { group: 'СИТ 2к. 1' }, { group: 'СИТ 2к. 1' }],
    ['a teacher', { teacher: 'доц. Иванов & Ко' }, { teacher: 'доц. Иванов & Ко' }],
    ['both', { group: 'СИТ 2к. 1', teacher: 'Иванов' }, { group: 'СИТ 2к. 1', teacher: 'Иванов' }],
  ])('asks with %s, for a visitor without a token', async (_, filters, sent) => {
    resetSession('visitor');
    const requests = mockFetch(html);

    await exportExamHtml(RUN, filters);

    expect(requests).toHaveLength(1);
    const url = new URL(requests[0].url, 'http://localhost');
    expect(url.pathname).toBe(`/api/exam-schedules/${RUN}/export`);
    expect(Object.fromEntries(url.searchParams)).toEqual(sent);
    if (Object.keys(sent).length === 0) expect(url.search).toBe('');
    expect(requests[0].headers.has('Authorization')).toBe(false);
  });

  it('rejects with the status when the server refuses a draft', async () => {
    resetSession('visitor');
    mockFetch(
      () =>
        new Response(JSON.stringify({ detail: 'Непубликуваните графици са само за служители', status: 401 }), {
          status: 401,
          headers: { 'Content-Type': 'application/problem+json' },
        }),
    );

    await expect(exportExamHtml(RUN, {})).rejects.toMatchObject({ name: 'ApiError', status: 401 });
  });
});

describe('unwrap (#383)', () => {
  const NUMBER = '3f2b8c1e-0000-4000-8000-000000000001';

  function thrownBy(headers: Record<string, string>): unknown {
    try {
      unwrap({ error: { detail: 'boom' }, response: new Response(null, { status: 500, headers }) });
    } catch (e) {
      return e;
    }
    throw new Error('unwrap did not throw');
  }

  it('keeps the request number of a failed answer', () => {
    const e = thrownBy({ 'X-Request-Id': NUMBER });
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ message: 'boom', status: 500, requestId: NUMBER });
  });

  it.each([
    ['no header', {}],
    ['a short value', { 'X-Request-Id': 'abc' }],
    ['a value with markup', { 'X-Request-Id': '<script>alert(1)</script>' }],
    ['a value of 65 characters', { 'X-Request-Id': 'a'.repeat(65) }],
  ])('has no request number for %s', (_, headers) => {
    const e = thrownBy(headers);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).requestId).toBeUndefined();
  });

  it('returns the data of an answer that succeeded', () => {
    const response = new Response(null, { headers: { 'X-Request-Id': NUMBER } });
    expect(unwrap({ data: 'ok', response })).toBe('ok');
  });
});
