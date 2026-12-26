import { AppBar, Box, Container, Tab, Tabs, Toolbar, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { api, unwrap, type DatasetSummary, type TimeGrid, type TimetableStatus } from './api/client';
import { DEFAULT_GRID } from './lib/format';
import { AvailabilityPage } from './pages/AvailabilityPage';
import { GeneratePage } from './pages/GeneratePage';
import { ImportPage } from './pages/ImportPage';
import { SettingsPage } from './pages/SettingsPage';
import { TimetablesPage } from './pages/TimetablesPage';

type Page = 'timetables' | 'generate' | 'import' | 'teachers' | 'settings';

export function App() {
  const [page, setPage] = useState<Page>('timetables');
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [runs, setRuns] = useState<TimetableStatus[]>([]);
  const [grid, setGrid] = useState<TimeGrid>(DEFAULT_GRID);
  const [selectedRun, setSelectedRun] = useState<string | undefined>(
    () => localStorage.getItem('timetable.selectedRun') ?? undefined,
  );

  const refresh = useCallback(async () => {
    const [d, r] = await Promise.all([api.GET('/api/datasets'), api.GET('/api/timetables')]);
    setDatasets(unwrap(d));
    setRuns(unwrap(r));
  }, []);

  useEffect(() => {
    void refresh().catch(() => undefined);
    void api.GET('/api/time-grid').then((g) => g.data && setGrid(g.data));
  }, [refresh]);

  // Follow running solvers, and pick up data that arrives later (e.g. after a backend restart).
  const solving = runs.some((r) => r.status === 'SOLVING');
  const waiting = runs.length === 0;
  useEffect(() => {
    if (!solving && !waiting) return;
    const timer = setInterval(() => void refresh().catch(() => undefined), solving ? 2000 : 5000);
    return () => clearInterval(timer);
  }, [solving, waiting, refresh]);

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [page, refresh]);

  const selectRun = (id: string) => {
    setSelectedRun(id);
    localStorage.setItem('timetable.selectedRun', id);
  };

  return (
    <Box>
      <AppBar position="static" color="primary">
        <Toolbar>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            Учебен разпис — ТУ Варна (пилот)
          </Typography>
        </Toolbar>
        <Tabs value={page} onChange={(_, value: Page) => setPage(value)} textColor="inherit"
          indicatorColor="secondary"
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          aria-label="Раздели"
        >
          <Tab value="timetables" label="Разписи" />
          <Tab value="generate" label="Генериране" />
          <Tab value="import" label="Импорт" />
          <Tab value="teachers" label="Преподаватели" />
          <Tab value="settings" label="Настройки" />
        </Tabs>
      </AppBar>
      <Container maxWidth={false} sx={{ py: 3 }}>
        {page === 'import' && (
          <ImportPage
            datasets={datasets}
            onImported={() => {
              void refresh();
              setPage('generate');
            }}
          />
        )}
        {page === 'generate' && (
          <GeneratePage
            datasets={datasets}
            runs={runs}
            selectedRun={selectedRun}
            onSelectRun={selectRun}
            onChanged={() => void refresh()}
          />
        )}
        {page === 'teachers' && <AvailabilityPage grid={grid} />}
        {page === 'settings' && <SettingsPage />}
        {page === 'timetables' && (
          <TimetablesPage runs={runs} selectedRun={selectedRun} onSelectRun={selectRun} grid={grid} />
        )}
      </Container>
    </Box>
  );
}
