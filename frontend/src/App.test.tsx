import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The clients take `fetch` when they are created, so the stand-in server is in place before the imports.
type Handler = (request: Request) => Response | Promise<Response>;
const server = vi.hoisted(() => {
  const state = { routes: new Map<string, Handler>(), calls: [] as Request[] };
  // A browser resolves `/api/...` against the page; Node's Request needs the full address.
  const NodeRequest = globalThis.Request;
  globalThis.Request = class extends NodeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === 'string' ? new URL(input, globalThis.location.href) : input, init);
    }
  };
  globalThis.fetch = (async (input: Request) => {
    state.calls.push(input.clone());
    const path = new URL(input.url).pathname;
    const handler = state.routes.get(`${input.method} ${path}`);
    if (!handler) return new Response(JSON.stringify({ title: 'not found', status: 404 }), { status: 404 });
    return handler(input);
  }) as typeof fetch;
  return state;
});

import { App } from './App';
import { resetSession } from './auth/session';
import { DEFAULT_GRID } from './lib/format';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
const unauthorized = () => json({ title: 'Unauthorized', status: 401 }, 401);

function run(publication: 'DRAFT' | 'PUBLISHED', id = '11111111-1111-1111-1111-111111111111') {
  return {
    id,
    datasetId: '22222222-2222-2222-2222-222222222222',
    status: 'SOLVED',
    score: '0hard/-10soft',
    feasible: true,
    lessons: 10,
    createdAt: '2026-12-01T10:00:00Z',
    publication,
    ...(publication === 'PUBLISHED' ? { publishedAt: '2026-12-02T10:00:00Z' } : {}),
  };
}

/** A token whose payload names the user, as Keycloak's does. */
const TOKEN = `x.${btoa(JSON.stringify({ preferred_username: 'planner' }))}.y`;
const staffSession = { accessToken: TOKEN, expiresIn: 300, roles: ['staff'] };

function route(key: string, handler: Handler) {
  server.routes.set(key, handler);
}

/** Every call the server answers for the pages; staff calls need the token. */
function serve(runs: unknown[]) {
  const staffOnly = (body: unknown): Handler => (r) =>
    r.headers.get('Authorization') === `Bearer ${TOKEN}` ? json(body) : unauthorized();
  route('GET /api/time-grid', () => json({ slots: [] }));
  route('GET /api/timetables', () => json(runs));
  route('GET /api/datasets', staffOnly([]));
  route('GET /api/settings', staffOnly({}));
  route('GET /api/timetables/11111111-1111-1111-1111-111111111111/filters', () =>
    json({ teachers: [], specialties: [], courses: [], groups: [] }),
  );
  route('GET /api/timetables/11111111-1111-1111-1111-111111111111/sheets', () => json([]));
}

const calls = (key: string) =>
  server.calls.filter((c) => `${c.method} ${new URL(c.url).pathname}` === key);

describe('App by role', () => {
  beforeEach(() => {
    resetSession();
    server.routes.clear();
    server.calls.length = 0;
    // These tests are about the timetables page; the start page without a hash is the public search.
    globalThis.history.replaceState(null, '', '/#timetables');
  });
  afterEach(() => vi.useRealTimers());

  it('shows a visitor the published timetables and no staff action, without login', async () => {
    serve([run('PUBLISHED')]);
    route('POST /auth/refresh', unauthorized);
    render(<App />);

    expect((await screen.findAllByText(/Публикуван/)).length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Разписи' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Вход' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Генериране' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Импорт' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Настройки' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отмени публикуването' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Изход' })).not.toBeInTheDocument();
    expect(calls('GET /api/datasets')).toHaveLength(0);
  });

  it('names a timetable by its imported data for staff (#556)', async () => {
    serve([run('DRAFT')]);
    route('GET /api/datasets', () => json([{ id: run('DRAFT').datasetId, name: 'зимен.json', warnings: [] }]));
    route('POST /auth/refresh', () => json(staffSession));
    render(<App />);
    expect(await screen.findByText(/^зимен\.json — .+ — 0hard\/-10soft \(Чернова\)$/)).toBeInTheDocument();
  });

  it.each([
    ['answers 500', () => json({ status: 500 }, 500), 'Сървърът не успя да изпълни заявката. Опитайте отново по-късно.'],
    ['cannot be reached', () => Promise.reject(new TypeError('Failed to fetch')), 'Няма връзка със сървъра. Проверете мрежата и опитайте отново.'],
  ])('tells staff that the names are missing when the list of data %s, and still shows the timetable (#556)', async (_, answer, why) => {
    serve([run('DRAFT')]);
    route('GET /api/datasets', answer);
    route('POST /auth/refresh', () => json(staffSession));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(`Имената на данните не могат да бъдат заредени. ${why}`);
    expect(screen.getByLabelText('Разпис')).toHaveTextContent(/^[\d.]+ г\., .+ — 0hard\/-10soft \(Чернова\)$/);
    await waitFor(() => expect(calls(`GET /api/timetables/${run('DRAFT').id}/sheets`)).toHaveLength(1));
  });

  it('opens the public search first when the address names no page', async () => {
    globalThis.history.replaceState(null, '', '/');
    serve([run('PUBLISHED')]);
    route('POST /auth/refresh', unauthorized);
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Намерете своя разпис' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Моят разпис', selected: true })).toBeInTheDocument();
    expect(screen.getByLabelText('Факултетен номер')).toBeInTheDocument();
    expect(globalThis.location.hash).toBe('#search');
  });

  it('tells a visitor when nothing is published yet', async () => {
    serve([]);
    route('POST /auth/refresh', unauthorized);
    render(<App />);
    expect(await screen.findByText('Все още няма публикувани разписи. Проверете отново по-късно.')).toBeInTheDocument();
  });

  it.each([
    ['a visitor', unauthorized, 'Все още няма публикувани разписи. Проверете отново по-късно.'],
    ['staff', () => json(staffSession), 'Няма генерирани разписи. Импортирайте данни и стартирайте генериране.'],
  ])('shows %s a loading bar, not an empty list, until the timetables have come', async (_, refresh, empty) => {
    serve([]);
    route('POST /auth/refresh', refresh);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    route('GET /api/timetables', async () => {
      await held;
      return json([]);
    });
    render(<App />);

    expect(await screen.findByRole('progressbar', { name: 'Разписите се зареждат' })).toBeInTheDocument();
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
    release();
    expect(await screen.findByText(empty)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: 'Разписите се зареждат' })).not.toBeInTheDocument();
  });

  it('shows the loading bar again after login: the empty list of the visitor does not count for the planner', async () => {
    serve([]);
    route('POST /auth/refresh', unauthorized);
    route('POST /auth/login', () => json(staffSession));
    render(<App />);
    expect(await screen.findByText(/Все още няма публикувани разписи/)).toBeInTheDocument();

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    route('GET /api/timetables', async () => {
      await held;
      return json([run('DRAFT')]);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Вход' }));
    fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: 'planner' } });
    fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Вход' }));

    expect(await screen.findByRole('progressbar', { name: 'Разписите се зареждат' })).toBeInTheDocument();
    expect(screen.queryByText(/Няма генерирани разписи/)).not.toBeInTheDocument();
    release();
    expect(await screen.findByRole('button', { name: 'Публикувай' })).toBeInTheDocument();
  });

  it('lets staff log in and publish a draft after confirming', async () => {
    serve([run('DRAFT')]);
    route('POST /auth/refresh', unauthorized);
    route('POST /auth/login', async (r) => {
      const body = (await r.json()) as { username: string; password: string };
      return body.password === 'secret' ? json(staffSession) : unauthorized();
    });
    route('POST /api/timetables/11111111-1111-1111-1111-111111111111/publish', (r) =>
      r.headers.get('Authorization') === `Bearer ${TOKEN}` ? json(run('PUBLISHED')) : unauthorized(),
    );
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Вход' }));
    fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: 'planner' } });
    fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Вход' }));

    expect(await screen.findByRole('tab', { name: 'Генериране' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Импорт' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Настройки' })).toBeInTheDocument();
    expect(screen.getByText('planner')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Вход' })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Публикувай' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/видим за всички без вход/)).toBeInTheDocument();
    expect(calls('POST /api/timetables/11111111-1111-1111-1111-111111111111/publish')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Публикувай' }));

    await waitFor(() =>
      expect(calls('POST /api/timetables/11111111-1111-1111-1111-111111111111/publish')).toHaveLength(1),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lets staff cancel a published timetable after confirming, and go back without doing it', async () => {
    serve([run('PUBLISHED')]);
    route('POST /auth/refresh', () => json(staffSession));
    route('POST /api/timetables/11111111-1111-1111-1111-111111111111/cancel', () => json({ ...run('PUBLISHED'), publication: 'CANCELLED' }));
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Отмени публикуването' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Назад' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls('POST /api/timetables/11111111-1111-1111-1111-111111111111/cancel')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Отмени публикуването' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Отмени разписа' }));
    await waitFor(() =>
      expect(calls('POST /api/timetables/11111111-1111-1111-1111-111111111111/cancel')).toHaveLength(1),
    );
    expect(screen.queryByRole('button', { name: 'Публикувай' })).not.toBeInTheDocument();
  });

  it('gives an admin the same actions as staff: the state of a draft and its publish button', async () => {
    serve([run('DRAFT')]);
    route('POST /auth/refresh', () => json({ ...staffSession, roles: ['admin'] }));
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Публикувай' })).toBeInTheDocument();
    expect(screen.getByText('Чернова')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отмени публикуването' })).not.toBeInTheDocument();
  });

  it('sends a visitor who opens a staff page to login and then to that page', async () => {
    globalThis.history.replaceState(null, '', '/#settings');
    serve([]);
    route('POST /auth/refresh', unauthorized);
    route('POST /auth/login', () => json(staffSession));
    render(<App />);

    expect(await screen.findByText('Вход за служители')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: 'planner' } });
    fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Вход' }));

    await waitFor(() => expect(screen.getByRole('tab', { name: 'Настройки' })).toHaveAttribute('aria-selected', 'true'));
    expect(globalThis.location.hash).toBe('#settings');
  });

  it('shows the loading bar on Generate after login until the datasets of the planner have come', async () => {
    globalThis.history.replaceState(null, '', '/#generate');
    serve([run('DRAFT')]);
    route('POST /auth/refresh', unauthorized);
    route('POST /auth/login', () => json(staffSession));
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    route('GET /api/datasets', async () => {
      await held;
      return json([]);
    });
    render(<App />);

    // As a visitor the app has already loaded the runs (and no datasets); that must not count for the planner.
    expect(await screen.findByText('Вход за служители')).toBeInTheDocument();
    await waitFor(() => expect(calls('GET /api/timetables').length).toBeGreaterThan(0));
    fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: 'planner' } });
    fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Вход' }));

    expect(await screen.findByRole('progressbar', { name: 'Зареждане на данните' })).toBeInTheDocument();
    release();
    await waitFor(() =>
      expect(screen.queryByRole('progressbar', { name: 'Зареждане на данните' })).not.toBeInTheDocument(),
    );
  });

  it('sends a user whose session expired to login and back to the same page', async () => {
    globalThis.history.replaceState(null, '', '/#generate');
    serve([run('DRAFT')]);
    route('POST /auth/refresh', () => json(staffSession));
    render(<App />);
    expect(await screen.findByText(/Генериране на разпис/)).toBeInTheDocument();

    // The session ends on the server: calls are refused and renewing fails.
    route('POST /auth/refresh', unauthorized);
    route('GET /api/datasets', unauthorized);
    route('POST /auth/login', () => json(staffSession));
    fireEvent.click(screen.getByRole('tab', { name: 'Импорт' }));

    expect(await screen.findByText('Сесията изтече. Влезте отново, за да продължите.')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Генериране' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: 'planner' } });
    fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Вход' }));

    await waitFor(() => expect(screen.getByRole('tab', { name: 'Импорт' })).toHaveAttribute('aria-selected', 'true'));
    expect(globalThis.location.hash).toBe('#import');
  });

  it('logs out back to the published timetables', async () => {
    globalThis.history.replaceState(null, '', '/#generate');
    serve([run('DRAFT')]);
    route('POST /auth/refresh', () => json(staffSession));
    route('POST /auth/logout', () => new Response(null, { status: 204 }));
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Изход' }));
    expect(await screen.findByRole('button', { name: 'Вход' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Генериране' })).not.toBeInTheDocument();
    expect(globalThis.location.hash).toBe('#timetables');
    expect(calls('POST /auth/logout')).toHaveLength(1);
  });

  it('shows progress in the dialog while publishing runs', async () => {
    serve([run('DRAFT')]);
    route('POST /auth/refresh', () => json(staffSession));
    let answer: (r: Response) => void = () => undefined;
    route('POST /api/timetables/11111111-1111-1111-1111-111111111111/publish', () => new Promise((done) => (answer = done)));
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Публикувай' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Публикувай' }));

    expect(await within(dialog).findByRole('progressbar', { name: 'Изпълнява се' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Публикуване…/ })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Назад' })).toBeDisabled();

    answer(json(run('PUBLISHED')));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('tells staff in Bulgarian when publishing fails for lack of connection or on the server', async () => {
    serve([run('DRAFT')]);
    route('POST /auth/refresh', () => json(staffSession));
    route('POST /api/timetables/11111111-1111-1111-1111-111111111111/publish', () => {
      throw new TypeError('Failed to fetch');
    });
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Публикувай' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Публикувай' }));
    expect(
      await within(dialog).findByText('Няма връзка със сървъра. Проверете мрежата и опитайте отново.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();

    route('POST /api/timetables/11111111-1111-1111-1111-111111111111/publish', () => json({ status: 500 }, 500));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Публикувай' }));
    expect(
      await within(dialog).findByText('Сървърът не успя да изпълни заявката. Опитайте отново по-късно.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/HTTP 500/)).not.toBeInTheDocument();
  });

  it('lets the tab bar scroll so every staff tab, also „Преподаватели“, is reachable on a narrow screen', async () => {
    serve([run('DRAFT')]);
    route('POST /auth/refresh', () => json(staffSession));
    route('GET /api/teacher-availability', () => json([]));
    render(<App />);

    const tab = await screen.findByRole('tab', { name: 'Преподаватели' });
    const bar = screen.getByRole('tablist', { name: 'Раздели' });
    expect(bar.closest('.MuiTabs-scroller')).toHaveClass('MuiTabs-scrollableX');
    expect(screen.getByRole('tab', { name: 'Настройки' })).toBeInTheDocument();
    fireEvent.click(tab);
    await waitFor(() => expect(tab).toHaveAttribute('aria-selected', 'true'));
    expect(globalThis.location.hash).toBe('#teachers');
  });

  it('hides „Преподаватели“ from a visitor and sends #teachers to login', async () => {
    globalThis.history.replaceState(null, '', '/#teachers');
    serve([]);
    route('POST /auth/refresh', unauthorized);
    render(<App />);

    expect(await screen.findByText('Вход за служители')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Преподаватели' })).not.toBeInTheDocument();
    expect(calls('GET /api/teacher-availability')).toHaveLength(0);
  });

  describe('in the history of the browser (#568)', () => {
    const tab = (name: string) => screen.getByRole('tab', { name });
    const opened = (name: string) => waitFor(() => expect(tab(name)).toHaveAttribute('aria-selected', 'true'));

    it('goes back through the opened tabs and forward again', async () => {
      globalThis.history.replaceState(null, '', '/#search');
      serve([]);
      route('POST /auth/refresh', () => json(staffSession));
      render(<App />);
      await screen.findByRole('tab', { name: 'Импорт' });
      const before = globalThis.history.length;
      fireEvent.click(tab('Разписи'));
      fireEvent.click(tab('Импорт'));
      expect(globalThis.history.length).toBe(before + 2);

      globalThis.history.back();
      await opened('Разписи');
      globalThis.history.back();
      await opened('Моят разпис');
      expect(await screen.findByRole('heading', { name: 'Намерете своя разпис' })).toBeInTheDocument();
      globalThis.history.forward();
      await opened('Разписи');
      globalThis.history.forward();
      await opened('Импорт');
      expect(globalThis.location.hash).toBe('#import');
    });

    it('adds no entry when the open tab is chosen again', async () => {
      serve([]);
      route('POST /auth/refresh', unauthorized);
      render(<App />);
      await screen.findByRole('tab', { name: 'Изпити' });
      fireEvent.click(tab('Изпити'));
      const before = globalThis.history.length;
      fireEvent.click(tab('Изпити'));
      expect(globalThis.history.length).toBe(before);
      expect(globalThis.location.hash).toBe('#exams');
    });

    it('keeps the search filters over another tab and back, and never writes the faculty number', async () => {
      globalThis.history.replaceState(null, '', '/#search');
      const push = vi.spyOn(globalThis.history, 'pushState');
      const replace = vi.spyOn(globalThis.history, 'replaceState');
      serve([run('PUBLISHED')]);
      route('GET /api/timetables/11111111-1111-1111-1111-111111111111/filters', () =>
        json({ teachers: [], specialties: [], courses: [2], groups: [], studyForms: [], academicYears: [], departments: [], faculties: [], rooms: [] }),
      );
      route('GET /api/students/21621001/timetable', () => json({ title: 'not found', status: 404 }, 404));
      route('POST /auth/refresh', unauthorized);
      render(<App />);

      fireEvent.change(await screen.findByLabelText('Факултетен номер'), { target: { value: '21621001' } });
      fireEvent.submit(screen.getByLabelText('Факултетен номер'));
      await waitFor(() => expect(calls('GET /api/students/21621001/timetable')).toHaveLength(1));
      await screen.findByText(/Няма публикуван разпис за този факултетен номер/);
      fireEvent.mouseDown(await screen.findByLabelText('Курс'));
      fireEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '2' }));
      await waitFor(() => expect(globalThis.location.search).toBe('?course=2'));

      fireEvent.click(await screen.findByRole('tab', { name: 'Изпити' }));
      await opened('Изпити');
      globalThis.history.back();
      await opened('Моят разпис');
      await waitFor(() => expect(screen.getByLabelText('Курс')).toHaveTextContent('2'));
      expect(globalThis.location.search).toBe('?course=2');

      const written = [...push.mock.calls, ...replace.mock.calls];
      // One entry for the chosen filter (#699) and one for the tab, none for the lookup.
      expect(push).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(written)).not.toContain('21621001');
      expect(globalThis.location.href).not.toContain('21621001');
      push.mockRestore();
      replace.mockRestore();
    });

    const searchWithCourses = () => {
      serve([run('PUBLISHED')]);
      route('GET /api/timetables/11111111-1111-1111-1111-111111111111/filters', () =>
        json({ teachers: [], specialties: [], courses: [2, 3], groups: [], studyForms: [], academicYears: [], departments: [], faculties: [], rooms: [] }),
      );
    };
    const chooseCourse = async (course: string) => {
      fireEvent.mouseDown(await screen.findByLabelText('Курс'));
      fireEvent.click(await within(await screen.findByRole('listbox')).findByRole('option', { name: course }));
      await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    };

    it('goes back from another tab to the chosen filter and then to the search without it (#699)', async () => {
      globalThis.history.pushState(null, '', '/#search');
      searchWithCourses();
      route('POST /auth/refresh', unauthorized);
      render(<App />);
      await chooseCourse('2');
      fireEvent.click(tab('Изпити'));
      await opened('Изпити');

      globalThis.history.back();
      await opened('Моят разпис');
      await waitFor(() => expect(screen.getByLabelText('Курс')).toHaveTextContent('2'));
      expect(globalThis.location.search).toBe('?course=2');
      globalThis.history.back();
      expect(await screen.findByText(/Изберете поне един филтър/)).toBeInTheDocument();
      expect(tab('Моят разпис')).toHaveAttribute('aria-selected', 'true');
      expect(globalThis.location.search).toBe('');
    });

    it('counts the entries of the filters and of the tabs together, so a move can be taken back (#699)', async () => {
      globalThis.history.pushState(null, '', '/#search');
      searchWithCourses();
      route('POST /auth/refresh', () => json(staffSession));
      render(<App />);
      await screen.findByRole('tab', { name: 'Импорт' });
      const entry = () => (globalThis.history.state as { entry: number }).entry;
      const first = entry();
      await chooseCourse('2');
      expect(entry()).toBe(first + 1);
      await chooseCourse('3');
      expect(entry()).toBe(first + 2);
      globalThis.history.back();
      await waitFor(() => expect(screen.getByLabelText('Курс')).toHaveTextContent('2'));
      expect(entry()).toBe(first + 1);
      fireEvent.click(tab('Импорт'));
      expect(entry()).toBe(first + 2);
    });

    it('follows back and forward between entries that also differ in the filters', async () => {
      // Chrome sends no hashchange here, jsdom does; without it the test sees what Chrome does.
      const swallow = (e: Event) => e.stopImmediatePropagation();
      globalThis.addEventListener('hashchange', swallow);
      serve([]);
      route('POST /auth/refresh', unauthorized);
      render(<App />);
      fireEvent.click(await screen.findByRole('tab', { name: 'Моят разпис' }));
      globalThis.history.replaceState(globalThis.history.state, '', '/?course=2#search');
      globalThis.history.back();
      await opened('Разписи');
      expect(globalThis.location.search).toBe('');
      globalThis.history.forward();
      await opened('Моят разпис');
      expect(globalThis.location.search).toBe('?course=2');
      globalThis.removeEventListener('hashchange', swallow);
    });

    it('shows the login and no staff data when a visitor goes back to a staff page after logout', async () => {
      globalThis.history.replaceState(null, '', '/#import');
      serve([]);
      const dataset = {
        id: 'd', name: 'зимен.json', importedAt: '2026-12-01T10:00:00Z', teachers: 5, perfokartas: 6, rows: 7,
        fullTimeRows: 4, partTimeRows: 3, lessons: 8, courseProjects: 0, memberships: 0, warnings: [],
      };
      route('GET /api/datasets', () => json([dataset]));
      route('POST /auth/refresh', () => json(staffSession));
      route('POST /auth/logout', () => new Response(null, { status: 204 }));
      render(<App />);
      expect(await screen.findByText('зимен.json')).toBeInTheDocument();
      fireEvent.click(tab('Настройки'));
      const before = globalThis.history.length;
      fireEvent.click(screen.getByRole('button', { name: 'Изход' }));
      await opened('Разписи');
      expect(globalThis.history.length).toBe(before);

      globalThis.history.back();
      expect(await screen.findByText('Вход за служители')).toBeInTheDocument();
      expect(globalThis.location.hash).toBe('#import');
      expect(screen.queryByText('зимен.json')).not.toBeInTheDocument();
    });

    it('leaves the login opened with „Вход“ when the visitor goes back', async () => {
      serve([]);
      route('POST /auth/refresh', unauthorized);
      render(<App />);
      fireEvent.click(await screen.findByRole('tab', { name: 'Изпити' }));
      fireEvent.click(screen.getByRole('button', { name: 'Вход' }));
      expect(await screen.findByText('Вход за служители')).toBeInTheDocument();
      globalThis.history.back();
      await screen.findByRole('tab', { name: 'Разписи', selected: true });
      expect(screen.queryByText('Вход за служители')).not.toBeInTheDocument();
    });
  });

  describe('has one main landmark below the header (#813)', () => {
    const title = 'Учебен разпис — ТУ Варна (пилот)';
    /** The title is there but outside `main`, as is every given part of the header. */
    const expectOutside = (main: HTMLElement, ...parts: HTMLElement[]) => {
      for (const part of [screen.getByText(title), ...parts]) expect(main).not.toContainElement(part);
    };

    it.each([
      ['Моят разпис', 'search', 'Намерете своя разпис'],
      ['Разписи', 'timetables', 'Преглед на разписите'],
      ['Изпити', 'exams', 'Нова изпитна сесия'],
      ['Генериране', 'generate', 'Генериране на разпис (редовно и задочно обучение)'],
      ['Импорт', 'import', 'Импорт на перфокарти'],
      ['Преподаватели', 'teachers', 'Заетост и желания на преподавателите'],
      ['Настройки', 'settings', 'Настройки на семестъра'],
    ])('with the content of the tab „%s“ in it, and the tabs and „Изход“ outside', async (tab, hash, heading) => {
      globalThis.history.replaceState(null, '', `/#${hash}`);
      serve([run('DRAFT')]);
      route('POST /auth/refresh', () => json(staffSession));
      render(<App />);

      const content = await screen.findByRole('heading', { name: heading });
      expect(screen.getByRole('tab', { name: tab, selected: true })).toBeInTheDocument();
      // getByRole fails when there is more than one.
      const main = screen.getByRole('main');
      expect(main).toContainElement(content);
      expectOutside(main, screen.getByRole('tablist', { name: 'Раздели' }), screen.getByRole('button', { name: 'Изход' }));
    });

    it('with „Вход“ of the header outside for a visitor', async () => {
      serve([run('PUBLISHED')]);
      route('POST /auth/refresh', unauthorized);
      render(<App />);
      const login = await screen.findByRole('button', { name: 'Вход' });
      expectOutside(screen.getByRole('main'), login, screen.getByRole('tablist', { name: 'Раздели' }));
    });

    it('with the login of a visitor who opens a staff page in it', async () => {
      globalThis.history.replaceState(null, '', '/#import');
      serve([]);
      route('POST /auth/refresh', unauthorized);
      render(<App />);
      const field = await screen.findByLabelText(/Потребителско име/);
      const main = screen.getByRole('main');
      expect(main).toContainElement(field);
      expectOutside(main);
    });

    it('with the login after an expired session in it', async () => {
      globalThis.history.replaceState(null, '', '/#import');
      serve([]);
      route('POST /auth/refresh', () => json(staffSession));
      render(<App />);
      await screen.findByRole('heading', { name: 'Импорт на перфокарти' });

      route('POST /auth/refresh', unauthorized);
      route('GET /api/datasets', unauthorized);
      fireEvent.click(screen.getByRole('tab', { name: 'Генериране' }));
      expect(await screen.findByText('Сесията изтече. Влезте отново, за да продължите.')).toBeInTheDocument();
      const main = screen.getByRole('main');
      expect(main).toContainElement(screen.getByLabelText(/Потребителско име/));
      expectOutside(main);
    });

    it('with the loading bar of the session in it', async () => {
      serve([]);
      let answer: (response: Response) => void = () => undefined;
      route('POST /auth/refresh', () => new Promise<Response>((resolve) => (answer = resolve)));
      render(<App />);
      const bar = screen.getByRole('progressbar', { name: 'Зареждане' });
      const main = screen.getByRole('main');
      expect(main).toContainElement(bar);
      expectOutside(main, screen.getByRole('tablist', { name: 'Раздели' }));

      await waitFor(() => expect(calls('POST /auth/refresh')).toHaveLength(1));
      answer(unauthorized());
      await waitFor(() => expect(screen.queryByRole('progressbar', { name: 'Зареждане' })).not.toBeInTheDocument());
    });
  });

  describe('with unsaved hours of a teacher (#565)', () => {
    const availability = '/api/teacher-availability';
    const painted = () => screen.findByRole('gridcell', { name: 'вторник, 3. час: Невъзможно' });
    const press = async (name: string) =>
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }));
    const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    /**
     * The question after a move in the history. The application returns to the entry of the page with a second move,
     * which ends after the question has come; an answer before that mixes its own move with the one under way (#808).
     */
    const askedAndReturned = async () => {
      await screen.findByRole('dialog');
      await waitFor(() => expect(globalThis.location.hash).toBe('#teachers'));
    };

    /** Paints an hour on „Преподаватели“, opened at once or by its tab from the page `from`. */
    async function paintAnHour(from = '#teachers') {
      globalThis.history.replaceState(null, '', `/${from}`);
      serve([run('DRAFT')]);
      route('GET /api/time-grid', () => json(DEFAULT_GRID));
      route(`GET ${availability}`, () => json([{ teacher: 'ДОЦ А', slots: [] }]));
      route(`PUT ${availability}`, async (r) => json(await r.json()));
      route('POST /auth/refresh', () => json(staffSession));
      route('POST /auth/logout', () => new Response(null, { status: 204 }));
      render(<App />);
      if (from !== '#teachers') fireEvent.click(await screen.findByRole('tab', { name: 'Преподаватели' }));
      fireEvent.mouseDown(await screen.findByLabelText('Преподавател'));
      fireEvent.click(within(await screen.findByRole('listbox')).getByText('ДОЦ А'));
      fireEvent.mouseDown(screen.getByRole('gridcell', { name: 'вторник, 3. час: свободно' }));
      await painted();
    }

    it('asks before another tab; „Остани“ keeps the hours and gives the focus back', async () => {
      await paintAnHour();
      const tab = screen.getByRole('tab', { name: 'Импорт' });
      act(() => tab.focus());
      fireEvent.click(tab);
      await press('Остани');
      await closed();
      expect(await painted()).toBeInTheDocument();
      expect(tab).toHaveFocus();
      expect(globalThis.location.hash).toBe('#teachers');

      fireEvent.click(tab);
      await press('Откажи промените');
      await closed();
      expect(globalThis.location.hash).toBe('#import');
      expect(calls(`PUT ${availability}`)).toHaveLength(0);

      // The hours are given up, so the next change of tab does not ask.
      fireEvent.click(screen.getByRole('tab', { name: 'Настройки' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(globalThis.location.hash).toBe('#settings');
    });

    it('saves and then changes the tab; a failed save stays on the page', async () => {
      await paintAnHour();
      route(`PUT ${availability}`, () => json({ title: 'boom', status: 500 }, 500));
      fireEvent.click(screen.getByRole('tab', { name: 'Импорт' }));
      await press('Запиши');
      expect(await screen.findByText(/^Не е записано\./)).toBeInTheDocument();
      await closed();
      expect(await painted()).toBeInTheDocument();
      expect(globalThis.location.hash).toBe('#teachers');

      route(`PUT ${availability}`, async (r) => json(await r.json()));
      fireEvent.click(screen.getByRole('tab', { name: 'Импорт' }));
      await press('Запиши');
      await waitFor(() => expect(globalThis.location.hash).toBe('#import'));
      expect(await calls(`PUT ${availability}`).at(-1)?.json()).toEqual({
        teacher: 'ДОЦ А',
        slots: [{ day: 'TUESDAY', hour: 3, kind: 'UNAVAILABLE' }],
      });
    });

    it('asks before „Изход“ and logs out only after the answer', async () => {
      await paintAnHour();
      fireEvent.click(screen.getByRole('button', { name: 'Изход' }));
      await press('Остани');
      await closed();
      expect(await painted()).toBeInTheDocument();
      expect(calls('POST /auth/logout')).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Изход' }));
      await press('Запиши');
      expect(await screen.findByRole('button', { name: 'Вход' })).toBeInTheDocument();
      expect(calls(`PUT ${availability}`)).toHaveLength(1);
      expect(calls('POST /auth/logout')).toHaveLength(1);
    });

    it('asks when another page is typed into the address', async () => {
      await paintAnHour();
      globalThis.location.hash = '#import';
      await askedAndReturned();
      await press('Остани');
      await closed();
      expect(globalThis.location.hash).toBe('#teachers');
      expect(await painted()).toBeInTheDocument();
    });

    it('asks before „back“ and keeps the entries of the history, whatever the answer', async () => {
      await paintAnHour('#settings');
      globalThis.history.back();
      await askedAndReturned();
      await press('Остани');
      await closed();
      expect(globalThis.location.hash).toBe('#teachers');
      expect(await painted()).toBeInTheDocument();

      globalThis.history.back();
      await askedAndReturned();
      await press('Откажи промените');
      await waitFor(() => expect(globalThis.location.hash).toBe('#settings'));
      expect(await screen.findByRole('tab', { name: 'Настройки', selected: true })).toBeInTheDocument();
      globalThis.history.forward();
      await screen.findByRole('tab', { name: 'Преподаватели', selected: true });
      expect(globalThis.location.hash).toBe('#teachers');
    });

    it('keeps the hours behind the login when the session has expired at the save', async () => {
      await paintAnHour();
      route(`PUT ${availability}`, unauthorized);
      route('POST /auth/refresh', unauthorized);
      route('POST /auth/login', () => json(staffSession));
      fireEvent.click(screen.getByRole('button', { name: 'Запази' }));

      expect(await screen.findByText('Сесията изтече. Влезте отново, за да продължите.')).toBeInTheDocument();
      expect(screen.queryByRole('grid')).not.toBeInTheDocument();
      // The page is still mounted, only hidden, and neither it nor the login brings a second landmark (#813).
      expect(screen.getByRole('grid', { hidden: true })).not.toBeVisible();
      const mains = screen.getAllByRole('main', { hidden: true });
      expect(mains).toHaveLength(1);
      expect(mains[0]).toContainElement(screen.getByLabelText(/Потребителско име/));
      fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: 'planner' } });
      fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: 'secret' } });
      fireEvent.click(screen.getByRole('button', { name: 'Вход' }));
      expect(await painted()).toBeInTheDocument();
      expect(screen.getByText('Има незаписани промени')).toBeInTheDocument();
    });
  });

  describe('after an import (#569)', () => {
    const old = {
      id: 'old', name: 'стар.json', importedAt: '2026-12-01T10:00:00Z', teachers: 5, perfokartas: 6, rows: 7,
      fullTimeRows: 4, partTimeRows: 3, lessons: 8, courseProjects: 0, memberships: 0, warnings: ['Стара бележка'],
    };
    const fresh = {
      ...old, id: 'new', name: 'зимен.json', importedAt: '2026-12-02T10:00:00Z', teachers: 27, lessons: 251,
      warnings: ['Седмиците на 60 занятия са съкратени'],
    };

    /** Opens the import page with one older dataset and sends a file that the server answers with `answer`. */
    async function importFile(answer: Handler) {
      globalThis.history.replaceState(null, '', '/#import');
      serve([run('DRAFT')]);
      let stored: unknown[] = [old];
      route('GET /api/datasets', () => json(stored));
      route('POST /api/datasets', (r) => {
        const response = answer(r);
        if (response instanceof Response && response.ok) stored = [fresh, old];
        return response;
      });
      route('POST /auth/refresh', () => json(staffSession));
      render(<App />);
      await screen.findByText('стар.json');
      const file = new File(['{}'], 'зимен.json', { type: 'application/json' });
      fireEvent.change(screen.getByTestId('file-input'), { target: { files: [file] } });
    }
    const notes = () =>
      screen.getAllByRole('button', { name: /^Бележки по данните/ }).map((b) => b.getAttribute('aria-expanded'));

    it('stays on the page, says what was read and opens only the notes of the new data', async () => {
      await importFile(() => json(fresh, 201));
      const message = await screen.findByText(/^Данните „зимен\.json“ са импортирани: 27 преподаватели, 251 седмични занятия\./);
      expect(message.closest('[role="alert"]')).toHaveClass('MuiAlert-colorSuccess');
      expect(message).not.toHaveTextContent('Няма бележки по данните.');
      expect(globalThis.location.hash).toBe('#import');
      expect(screen.getByRole('tab', { name: 'Импорт' })).toHaveAttribute('aria-selected', 'true');
      await waitFor(() => expect(notes()).toEqual(['true', 'false']));
      expect(screen.getByText('Седмиците на 60 занятия са съкратени')).toBeVisible();
    });

    it('says that there are no notes', async () => {
      await importFile(() => json({ ...fresh, warnings: [] }, 201));
      expect(await screen.findByText(/251 седмични занятия\. Няма бележки по данните\.$/)).toBeInTheDocument();
      expect(globalThis.location.hash).toBe('#import');
    });

    it('opens Generate with the new data chosen by „Към генериране“', async () => {
      await importFile(() => json(fresh, 201));
      fireEvent.click(await screen.findByRole('button', { name: 'Към генериране' }));
      expect(globalThis.location.hash).toBe('#generate');
      expect(await screen.findByRole('combobox', { name: 'Данни' })).toHaveTextContent('зимен.json');
    });

    it('shows and chooses the new data also when the list cannot be read again', async () => {
      await importFile(() => {
        route('GET /api/datasets', () => json({ status: 500 }, 500));
        return json(fresh, 201);
      });
      await screen.findByText(/^Данните „зимен\.json“ са импортирани/);
      expect(notes()).toEqual(['true', 'false']);
      fireEvent.click(screen.getByRole('button', { name: 'Към генериране' }));
      expect(await screen.findByRole('combobox', { name: 'Данни' })).toHaveTextContent('зимен.json');
    });

    it('shows the error of a failed import and no button', async () => {
      await importFile(() => json({ status: 400 }, 400));
      expect(await screen.findByText(/^Данните не са импортирани\./)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Към генериране' })).not.toBeInTheDocument();
      expect(globalThis.location.hash).toBe('#import');
    });
  });

  it('tells a visitor that the timetables could not be loaded, not that none is published', async () => {
    serve([]);
    route('GET /api/timetables', () => {
      throw new TypeError('Failed to fetch');
    });
    route('POST /auth/refresh', unauthorized);
    render(<App />);

    expect(
      await screen.findByText(/Разписите не могат да бъдат заредени\. Няма връзка със сървъра/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Все още няма публикувани разписи/)).not.toBeInTheDocument();
  });

  it('reads the lists again on every change of page, and every 2 s only while a run is being solved', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve([run('DRAFT')]);
    route('POST /auth/refresh', () => json(staffSession));
    render(<App />);
    const read = () => [calls('GET /api/timetables').length, calls('GET /api/datasets').length];
    const settle = () => act(() => vi.advanceTimersByTimeAsync(100));
    await screen.findByRole('tab', { name: 'Импорт' });
    await waitFor(() => expect(read()[1]).toBeGreaterThan(0));
    await settle();
    let [runs, datasets] = read();
    for (const name of ['Импорт', 'Генериране']) {
      fireEvent.click(screen.getByRole('tab', { name }));
      await settle();
      expect(read()).toEqual([++runs, ++datasets]);
    }
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(read()).toEqual([runs, datasets]);

    // The change of page brings the running timetable; from then on both lists are read every 2 s.
    route('GET /api/timetables', () => json([{ ...run('DRAFT'), status: 'SOLVING' }]));
    fireEvent.click(screen.getByRole('tab', { name: 'Импорт' }));
    await settle();
    expect(read()).toEqual([++runs, ++datasets]);
    await act(() => vi.advanceTimersByTimeAsync(4100));
    expect(read()).toEqual([runs + 2, datasets + 2]);
  });

  describe('when the server stops answering during a run (#570)', () => {
    const OUTDATED = /^Състоянието не може да бъде обновено; показано е последното известно\./;
    const solving = { ...run('DRAFT'), status: 'SOLVING' };
    const dataset = { id: solving.datasetId, name: 'зимен.json', lessons: 251, warnings: [] };
    const offline = () => {
      throw new TypeError('Failed to fetch');
    };
    const nextPoll = () => act(() => vi.advanceTimersByTimeAsync(2100));

    async function follow(page: 'generate' | 'timetables') {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      globalThis.history.replaceState(null, '', `/#${page}`);
      serve([solving]);
      route('GET /api/datasets', () => json([dataset]));
      route('POST /auth/refresh', () => json(staffSession));
      render(<App />);
      await screen.findByText(page === 'generate' ? 'Генерирани разписи' : /^зимен\.json — /);
      // The datasets have come too: only then is a failure one of a list already shown.
      await waitFor(() => expect(calls('GET /api/datasets').length).toBeGreaterThan(0));
      await nextPoll();
      expect(screen.queryByText(OUTDATED)).not.toBeInTheDocument();
    }

    it.each(['generate', 'timetables'] as const)('warns on #%s and removes the warning with the next answer', async (page) => {
      await follow(page);
      route('GET /api/timetables', offline);
      await nextPoll();
      expect(await screen.findAllByText(OUTDATED)).toHaveLength(1);
      expect(screen.getByText(OUTDATED)).toHaveTextContent('Няма връзка със сървъра. Проверете мрежата и опитайте отново.');
      expect(screen.getByText(page === 'generate' ? 'Генерирани разписи' : /^зимен\.json — /)).toBeInTheDocument();

      route('GET /api/timetables', () => json([solving]));
      await nextPoll();
      await waitFor(() => expect(screen.queryByText(OUTDATED)).not.toBeInTheDocument());
    });

    it('keeps the request number of the first failure while every poll fails in the same way (#383)', async () => {
      await follow('generate');
      let polls = 0;
      route('GET /api/timetables', () => {
        const answer = json({ status: 500 }, 500);
        answer.headers.set('X-Request-Id', `request-${++polls}`);
        return answer;
      });
      await nextPoll();
      expect(await screen.findByText(OUTDATED)).toHaveTextContent(/Номер на заявката: request-1\.$/);
      await nextPoll();
      expect(polls).toBeGreaterThan(1);
      expect(screen.getByText(OUTDATED)).toHaveTextContent(/Номер на заявката: request-1\.$/);
    });

    it('replaces the message about the names when the timetables fail as well', async () => {
      await follow('timetables');
      const NAMES = /^Имената на данните не могат да бъдат заредени\./;
      route('GET /api/datasets', offline);
      await nextPoll();
      expect(await screen.findByText(NAMES)).toBeInTheDocument();
      expect(screen.queryByText(OUTDATED)).not.toBeInTheDocument();
      route('GET /api/timetables', offline);
      await nextPoll();
      expect(await screen.findByText(OUTDATED)).toBeInTheDocument();
      expect(screen.queryByText(NAMES)).not.toBeInTheDocument();
    });

    it.each(['generate', 'timetables'] as const)(
      'reads the list again on #%s when the refused session could be renewed, and asks for no login',
      async (page) => {
        await follow(page);
        const solved = run('DRAFT');
        route('GET /api/timetables', () => json([solved]));
        await nextPoll();
        // No run is solving any more, so nothing asks again by itself.
        const before = calls('GET /api/timetables').length;
        const renewals = calls('POST /auth/refresh').length;
        route('GET /api/timetables', () =>
          calls('GET /api/timetables').length === before + 1 ? unauthorized() : json([solved]),
        );
        fireEvent.click(screen.getByRole('tab', { name: page === 'generate' ? 'Разписи' : 'Генериране' }));
        await act(() => vi.advanceTimersByTimeAsync(10_000));
        expect(calls('GET /api/timetables')).toHaveLength(before + 2);
        expect(calls('POST /auth/refresh')).toHaveLength(renewals + 1);
        expect(screen.queryByText(OUTDATED)).not.toBeInTheDocument();
        expect(screen.queryByText(/Сесията изтече/)).not.toBeInTheDocument();
      },
    );

    it('says that the session could not be renewed, not that it has ended, while the renewal gets no answer', async () => {
      await follow('generate');
      route('GET /api/timetables', unauthorized);
      route('POST /auth/refresh', offline);
      const before = calls('GET /api/timetables').length;
      await nextPoll();
      expect(await screen.findByText(OUTDATED)).toHaveTextContent(
        'Сесията не можа да бъде подновена. Проверете мрежата и опитайте отново.',
      );
      // Not asked twice in one go: without a new token the answer would be the same.
      expect(calls('GET /api/timetables')).toHaveLength(before + 1);
    });

    it('leads to the login when the session has ended, and shows no warning after it', async () => {
      await follow('generate');
      route('GET /api/timetables', unauthorized);
      route('POST /auth/refresh', unauthorized);
      route('POST /auth/login', () => json(staffSession));
      await nextPoll();
      expect(await screen.findByText('Сесията изтече. Влезте отново, за да продължите.')).toBeInTheDocument();
      expect(screen.queryByText(OUTDATED)).not.toBeInTheDocument();

      // The first answer after the login is still on its way: the ended session is no reason to warn any more.
      route('GET /api/timetables', () => new Promise(() => undefined));
      fireEvent.change(screen.getByLabelText(/Потребителско име/), { target: { value: 'planner' } });
      fireEvent.change(screen.getByLabelText(/Парола/), { target: { value: 'secret' } });
      fireEvent.click(screen.getByRole('button', { name: 'Вход' }));
      expect(await screen.findByText('Генерирани разписи')).toBeInTheDocument();
      expect(screen.queryByText(OUTDATED)).not.toBeInTheDocument();
    });
  });

  describe('after a colleague changed the draft on the screen (#557)', () => {
    const id = '11111111-1111-1111-1111-111111111111';
    const lists = 'GET /api/timetables';
    const sheets = `GET /api/timetables/${id}/sheets`;
    const pins = `POST /api/timetables/${id}/pins`;
    const entry = {
      lessonId: 'lab', day: 'MONDAY', startHour: 3, hours: 2, subgroup: '*', type: 'LAB', typeLabel: 'л.у.',
      subject: 'Програмни среди', subjectShort: 'ПС', teacher: 'Р. Радков', teacherId: 't', room: '404 ТВ', weeks: '', parity: 'EVERY',
    };
    const sheet = {
      key: 'k', academicYear: '2026/2027', semester: 'ЗИМЕН', course: 3, stream: '', specialty: 'СИТ', specialtyShort: 'СИТ',
      group: '1', language: 'BULGARIAN', subgroups: ['а'], entries: [entry], electives: [], notes: [],
      days: [{ day: 'MONDAY', label: 'понеделник', rows: [{ subgroup: 'а', cells: [{ startHour: 3, colSpan: 2, rowSpan: 1, entries: [0], shaded: false }] }] }],
    };
    const lesson = () => screen.findByRole('button', { name: /Програмни среди/ });

    /** Opens the draft at version 1, lets a colleague store `next`, and pins the class: refused with 409. */
    async function pinAfter(next: object, reason: string, list: Handler = () => json([next])) {
      serve([{ ...run('DRAFT'), version: 1 }]);
      route('GET /api/time-grid', () => json(DEFAULT_GRID));
      route(sheets, () => json([sheet]));
      route('POST /auth/refresh', () => json(staffSession));
      render(<App />);
      // The page asks for the sheets once; a second request (the search field settling, #559) would spoil the counts below.
      await waitFor(() => expect(calls(sheets)).toHaveLength(1));
      fireEvent.click(await lesson());

      route(lists, list);
      route(pins, () => json({ title: 'Conflict', status: 409, detail: reason }, 409));
      fireEvent.click(screen.getByRole('button', { name: 'Закрепи' }));
      expect(await screen.findByText(`Промяната не е възможна. ${reason}`)).toBeInTheDocument();
      const before = { lists: calls(lists).length, sheets: calls(sheets).length };
      fireEvent.click(screen.getByRole('button', { name: 'Зареди отново' }));
      await waitFor(() => {
        expect(calls(lists)).toHaveLength(before.lists + 1);
        expect(calls(sheets)).toHaveLength(before.sheets + 1);
      });
    }

    it('reads the list and the sheets again and sends the new version with the next change', async () => {
      const next = { ...run('DRAFT'), version: 7, score: '0hard/-7soft' };
      await pinAfter(next, 'Разписът е променен от друг потребител (версия 1, текуща 7); заредете го отново');
      await screen.findByText(/0hard\/-7soft/);
      expect(await lesson()).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('button', { name: 'Отмени последното' })).toBeDisabled();

      route(pins, () => json({ ...next, version: 8 }));
      fireEvent.click(await lesson());
      fireEvent.click(screen.getByRole('button', { name: 'Закрепи' }));
      await screen.findByText(/е закрепено/);
      expect(await calls(pins).at(-1)?.json()).toMatchObject({ version: 7 });
    });

    it.each<[string, Handler]>([
      ['a 500', () => json({ title: 'boom', status: 500 }, 500)],
      ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('says that the list could not be read again (%s) and loads it with the next click', async (_, broken) => {
      const next = { ...run('DRAFT'), version: 7 };
      await pinAfter(next, 'Разписът е променен от друг потребител (версия 1, текуща 7); заредете го отново', broken);
      expect(await screen.findByText(/^Разписът не може да бъде зареден отново\./)).toBeInTheDocument();

      route(lists, () => json([next]));
      route(pins, () => json({ ...next, version: 8 }));
      fireEvent.click(screen.getByRole('button', { name: 'Зареди отново' }));
      await waitFor(() => expect(screen.queryByText(/не може да бъде зареден отново/)).not.toBeInTheDocument());
      fireEvent.click(await lesson());
      fireEvent.click(screen.getByRole('button', { name: 'Закрепи' }));
      await screen.findByText(/е закрепено/);
      expect(await calls(pins).at(-1)?.json()).toMatchObject({ version: 7 });
    });

    it('takes the editing bar away when the timetable was published meanwhile', async () => {
      await pinAfter({ ...run('PUBLISHED'), version: 1 }, 'Разписът не може да бъде променен: е публикуван');
      await waitFor(() =>
        expect(screen.queryByRole('region', { name: 'Редактиране на разписа' })).not.toBeInTheDocument(),
      );
      expect(screen.getByText(/Програмни среди|ПС/)).toBeInTheDocument();
    });
  });
});
