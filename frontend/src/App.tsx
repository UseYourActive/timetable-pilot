import { AppBar, Box, Button, Container, LinearProgress, Tab, Tabs, Toolbar, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { api, unwrap, type DatasetSummary, type TimeGrid, type TimetableStatus } from './api/client';
import { continueAsVisitor, isStaff, logout, renew, useSession } from './auth/session';
import { describeError } from './lib/errors';
import { DEFAULT_GRID } from './lib/format';
import { AvailabilityPage } from './pages/AvailabilityPage';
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
  const name = window.location.hash.slice(1);
  return (PAGES as string[]).includes(name) ? (name as Page) : 'search';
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
  const [selectedRun, setSelectedRun] = useState<string | undefined>(
    () => localStorage.getItem('timetable.selectedRun') ?? undefined,
  );

  const setPage = useCallback((next: Page) => {
    setPageState(next);
    window.history.replaceState(null, '', `#${next}`);
  }, []);

  useEffect(() => {
    const onHash = () => setPageState(pageFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // After a page load the access token is gone; the refresh cookie brings the session back (ADR 0010).
  useEffect(() => {
    if (session.status === 'loading') void renew();
  }, [session.status]);

  const ready = session.status === 'visitor' || session.status === 'signed-in';
  const loadRuns = useCallback(async () => {
    setRuns(unwrap(await api.GET('/api/timetables')));
    setRunsLoadedFor(staff);
  }, [staff]);
  const refresh = useCallback(async () => {
    try {
      await loadRuns();
      if (staff) setDatasets(unwrap(await api.GET('/api/datasets')));
      else setDatasets([]);
      setDatasetsLoadedFor(staff);
      setLoadError(undefined);
    } catch (e) {
      setLoadError(describeError(e));
      throw e;
    }
  }, [staff, loadRuns]);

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
                onClick={() => {
                  void logout();
                  setPage('timetables');
                }}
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
            onChange={(_, value: Page) => setPage(value)}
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
      {session.status === 'loading' && <LinearProgress aria-label="Зареждане" />}
      <Container maxWidth={false} sx={{ py: 3 }}>
        {showLogin && (
          <LoginPage
            expired={expired}
            onLoggedIn={() => setLoginWanted(false)}
            onCancel={() => {
              if (expired) continueAsVisitor();
              setLoginWanted(false);
              setPage('timetables');
            }}
          />
        )}
        {!showLogin && ready && page === 'import' && (
          <ImportPage
            datasets={datasets}
            loaded={datasetsLoaded}
            loadError={loadError}
            onImported={() => {
              void refresh().catch(() => undefined);
              setPage('generate');
            }}
          />
        )}
        {!showLogin && ready && page === 'generate' && (
          <GeneratePage
            datasets={datasets}
            loaded={datasetsLoaded}
            loadError={loadError}
            runs={runs}
            selectedRun={selectedRun}
            onSelectRun={selectRun}
            onChanged={() => void refresh().catch(() => undefined)}
          />
        )}
        {!showLogin && ready && page === 'teachers' && <AvailabilityPage grid={grid} />}
        {!showLogin && ready && page === 'settings' && <SettingsPage />}
        {!showLogin && ready && page === 'exams' && <ExamsPage staff={staff} />}
        {!showLogin && ready && page === 'search' && <SearchPage runs={runs} runsLoaded={runsLoaded} grid={grid} loadError={loadError} />}
        {!showLogin && ready && page === 'timetables' && (
          <TimetablesPage
            runs={runs}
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
  );
}
