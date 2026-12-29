import { AppBar, Box, Button, Container, LinearProgress, Tab, Tabs, Toolbar, Typography } from '@mui/material';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, unwrap, type DatasetSummary, type TimeGrid, type TimetableStatus } from './api/client';
import { continueAsVisitor, getSession, isStaff, logout, readRenewed, renew, useSession } from './auth/session';
import { describeError, keepNumber } from './lib/errors';
import { DEFAULT_GRID } from './lib/format';
import { AvailabilityPage, type AskFirst } from './pages/AvailabilityPage';
import { ExamsPage } from './pages/ExamsPage';
import { GeneratePage } from './pages/GeneratePage';
import { ImportPage } from './pages/ImportPage';
import { LoginPage } from './pages/LoginPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { TimetablesPage } from './pages/TimetablesPage';

type Page = 'search' | 'timetables' | 'exams' | 'generate' | 'import' | 'teachers' | 'settings';

/** Pages for the roles staff and admin; visitors only read the published timetables. */
const STAFF_PAGES: Page[] = ['generate', 'import', 'teachers', 'settings'];
const PAGES: Page[] = ['search', 'timetables', 'exams', ...STAFF_PAGES];

/**
 * The page is kept in the address (#generate), so a reload or a new login returns to it. Without
 * one, the public search is the start page (#45).
 */
function pageFromHash(): Page {
  const name = globalThis.location.hash.slice(1);
  return (PAGES as string[]).includes(name) ? (name as Page) : 'search';
}

/** The place of the present entry among those of the application; undefined when the browser made the entry. */
function entryNumber(): number | undefined {
  const state = globalThis.history.state as { entry?: number } | null;
  return state?.entry;
}

/**
 * Why a list could not be read; nothing when the session has ended, because then the login says so (#570).
 * A refused call of a session that goes on means that it could not be renewed, not that it has ended.
 */
function loadFailure(e: unknown): string | undefined {
  const { status } = getSession();
  if (status === 'expired') return undefined;
  return describeError(
    e,
    status === 'signed-in' ? { 401: 'Сесията не можа да бъде подновена. Проверете мрежата и опитайте отново.' } : {},
  );
}

export function App() {
  const session = useSession();
  const staff = isStaff(session);
  const [page, setPageState] = useState<Page>(pageFromHash);
  const [loginWanted, setLoginWanted] = useState(false);
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  // For which role the datasets were last loaded: a visitor's empty list does not count once a planner logs in.
  const [datasetsLoadedFor, setDatasetsLoadedFor] = useState<boolean>();
  const datasetsLoaded = datasetsLoadedFor === staff;
  const [runs, setRuns] = useState<TimetableStatus[]>([]);
  // Like the datasets: the drafts of a planner are not in the list a visitor got.
  const [runsLoadedFor, setRunsLoadedFor] = useState<boolean>();
  const runsLoaded = runsLoadedFor === staff;
  const [grid, setGrid] = useState<TimeGrid>(DEFAULT_GRID);
  const [loadError, setLoadError] = useState<string>();
  // Only the datasets failed: the timetables are there, but without the names of their data (#556).
  const [datasetsError, setDatasetsError] = useState<string>();
  const [selectedRun, setSelectedRun] = useState<string | undefined>(
    () => localStorage.getItem('timetable.selectedRun') ?? undefined,
  );

  const entry = useRef(0);
  useEffect(() => {
    entry.current = entryNumber() ?? 0;
    globalThis.history.replaceState({ entry: entry.current }, '');
  }, []);

  /** For a page the user chooses: a new entry in the history, so "back" returns to the page before (#568). */
  const openPage = (next: Page) => {
    if (next === page) return;
    setPageState(next);
    entry.current += 1;
    globalThis.history.pushState({ entry: entry.current }, '', `#${next}`);
  };
  /** For a page the program chooses, after logout or without login: no new entry. */
  const replacePage = (next: Page) => {
    setPageState(next);
    globalThis.history.replaceState(globalThis.history.state, '', `#${next}`);
  };

  // Set while the open page has unsaved changes: the question to ask before it is left (#565).
  const [askFirst, setAskFirst] = useState<AskFirst>();
  const onUnsaved = useCallback((ask: AskFirst | undefined) => setAskFirst(() => ask), []);
  const leave: AskFirst = (go) => (askFirst ? askFirst(go) : go());

  useEffect(() => {
    // Not `hashchange`: Chrome sends none between two entries that also differ in the filters of the search.
    const onMove = () => {
      const next = pageFromHash();
      // An address typed by the user is a new entry without a number; the same address again is the same entry.
      const reached = entryNumber() ?? entry.current + (next === page ? 0 : 1);
      globalThis.history.replaceState({ entry: reached }, '');
      const steps = reached - entry.current;
      if (!askFirst || next === page) {
        entry.current = reached;
        setPageState(next);
        setLoginWanted(false);
        return;
      }
      // Return to the entry of the page on the screen until the user has decided; no entry is lost.
      globalThis.history.go(-steps);
      askFirst(() => {
        setPageState(next);
        globalThis.history.go(steps);
      });
    };
    globalThis.addEventListener('popstate', onMove);
    return () => globalThis.removeEventListener('popstate', onMove);
  }, [askFirst, page]);

  // After a page load the access token is gone; the refresh cookie brings the session back (ADR 0010).
  useEffect(() => {
    if (session.status === 'loading') void renew();
  }, [session.status]);

  const ready = session.status === 'visitor' || session.status === 'signed-in';
  // These three set state only in `then` and `catch`, so an effect may call them (rule set-state-in-effect).
  const loadRuns = useCallback(
    () =>
      readRenewed(() => api.GET('/api/timetables')).then((r) => {
        setRuns(unwrap(r));
        setRunsLoadedFor(staff);
      }),
    [staff],
  );
  const loadDatasets = useCallback(
    () =>
      (staff ? readRenewed(() => api.GET('/api/datasets')).then((r) => unwrap(r)) : Promise.resolve([]))
        .then((read) => {
          setDatasets(read);
          setDatasetsLoadedFor(staff);
          setDatasetsError(undefined);
        })
        .catch((e: unknown) => {
          setDatasetsError((shown) => keepNumber(shown, loadFailure(e)));
          throw e;
        }),
    [staff],
  );
  const refresh = useCallback(
    () =>
      loadRuns()
        .catch((e: unknown) => {
          // Now more than the datasets failed: one message for all of it.
          setDatasetsError(undefined);
          throw e;
        })
        .then(loadDatasets)
        .then(() => setLoadError(undefined))
        .catch((e: unknown) => {
          setLoadError((shown) => keepNumber(shown, loadFailure(e)));
          throw e;
        }),
    [loadRuns, loadDatasets],
  );

  useEffect(() => {
    void api
      .GET('/api/time-grid')
      .then((g) => g.data && setGrid(g.data))
      // design D8.1 exception: no message, the built-in DEFAULT_GRID is the same official grid.
      .catch(() => undefined);
  }, []);

  // Follow running solvers, and pick up data that arrives later (e.g. after a backend restart).
  const solving = runs.some((r) => r.status === 'SOLVING');
  const waiting = runs.length === 0;
  useEffect(() => {
    if (!ready || (!solving && !waiting)) return;
    const timer = setInterval(() => void refresh().catch(() => undefined), solving ? 2000 : 5000);
    return () => clearInterval(timer);
  }, [ready, solving, waiting, refresh]);

  useEffect(() => {
    if (ready) void refresh().catch(() => undefined);
  }, [ready, page, refresh]);

  const selectRun = (id: string) => {
    setSelectedRun(id);
    localStorage.setItem('timetable.selectedRun', id);
  };

  const expired = session.status === 'expired';
  const showLogin = (ready || expired) && (loginWanted || expired || (STAFF_PAGES.includes(page) && !staff));

  return (
    <Box>
      <AppBar position="static" color="primary">
        <Toolbar sx={{ gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            Учебен разпис — ТУ Варна (пилот)
          </Typography>
          {staff && (
            <>
              <Typography variant="body2">{session.username ?? 'Служител'}</Typography>
              <Button
                color="inherit"
                onClick={() =>
                  leave(() => {
                    void logout();
                    replacePage('timetables');
                  })
                }
              >
                Изход
              </Button>
            </>
          )}
          {session.status === 'visitor' && !showLogin && (
            <Button color="inherit" onClick={() => setLoginWanted(true)}>
              Вход
            </Button>
          )}
        </Toolbar>
        {!showLogin && (
          <Tabs
            value={page}
            onChange={(_, value: Page) => value !== page && leave(() => openPage(value))}
            textColor="inherit"
            indicatorColor="secondary"
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
            aria-label="Раздели"
          >
            <Tab value="search" label="Моят разпис" />
            <Tab value="timetables" label="Разписи" />
            <Tab value="exams" label="Изпити" />
            {staff && <Tab value="generate" label="Генериране" />}
            {staff && <Tab value="import" label="Импорт" />}
            {staff && <Tab value="teachers" label="Преподаватели" />}
            {staff && <Tab value="settings" label="Настройки" />}
          </Tabs>
        )}
      </AppBar>
      <Box component="main">
        {session.status === 'loading' && <LinearProgress aria-label="Зареждане" />}
        <Container maxWidth={false} sx={{ py: 3 }}>
          {showLogin && (
            <LoginPage
              expired={expired}
              onLoggedIn={() => setLoginWanted(false)}
              onCancel={() =>
                leave(() => {
                  if (expired) continueAsVisitor();
                  setLoginWanted(false);
                  replacePage('timetables');
                })
              }
            />
          )}
          {!showLogin && ready && page === 'import' && (
            <ImportPage
              datasets={datasets}
              loaded={datasetsLoaded}
              loadError={loadError}
              onImported={(dataset) => {
                // At once, so its notes show and Generate chooses it even while (or if not) the list is read again.
                setDatasets((current) => [dataset, ...current.filter((d) => d.id !== dataset.id)]);
                void refresh().catch(() => undefined);
              }}
              onGenerate={() => openPage('generate')}
            />
          )}
          {!showLogin && ready && page === 'generate' && (
            <GeneratePage
              datasets={datasets}
              loaded={datasetsLoaded}
              loadError={loadError}
              datasetsError={datasetsError}
              runs={runs}
              selectedRun={selectedRun}
              onSelectRun={selectRun}
              onChanged={() => void refresh().catch(() => undefined)}
            />
          )}
          {/* Unsaved hours wait behind the login when the session expires, also when a save is refused for it. */}
          {page === 'teachers' && (showLogin ? expired && askFirst : ready) && (
            <Box hidden={showLogin}>
              <AvailabilityPage grid={grid} onUnsaved={onUnsaved} />
            </Box>
          )}
          {!showLogin && ready && page === 'settings' && <SettingsPage />}
          {!showLogin && ready && page === 'exams' && <ExamsPage staff={staff} />}
          {!showLogin && ready && page === 'search' && <SearchPage runs={runs} runsLoaded={runsLoaded} grid={grid} loadError={loadError} />}
          {!showLogin && ready && page === 'timetables' && (
            <TimetablesPage
              runs={runs}
              datasets={datasets}
              datasetsLoaded={datasetsLoaded}
              datasetsError={datasetsError}
              runsLoaded={runsLoaded}
              selectedRun={selectedRun}
              onSelectRun={selectRun}
              grid={grid}
              canPublish={staff}
              loadError={loadError}
              onChanged={() => void refresh().catch(() => undefined)}
              onReload={loadRuns}
            />
          )}
        </Container>
      </Box>
    </Box>
  );
}
