import { AppBar, Box, Container, Tab, Tabs, Toolbar, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { api, unwrap, type DatasetSummary, type TimeGrid, type TimetableStatus } from './api/client';
import { DEFAULT_GRID } from './lib/format';
import { GeneratePage } from './pages/GeneratePage';
import { ImportPage } from './pages/ImportPage';
import { SettingsPage } from './pages/SettingsPage';
import { TimetablesPage } from './pages/TimetablesPage';

type Page = 'timetables' | 'generate' | 'import' | 'settings';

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

  // Follow running solvers.
  const solving = runs.some((r) => r.status === 'SOLVING');
  useEffect(() => {
    if (!solving) return;
    const timer = setInterval(() => void refresh().catch(() => undefined), 2000);
    return () => clearInterval(timer);
  }, [solving, refresh]);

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
        <Tabs value={page} onChange={(_, value: Page) => setPage(value)} textColor="inherit" indicatorColor="secondary">
          <Tab value="timetables" label="Разписи" />
          <Tab value="generate" label="Генериране" />
          <Tab value="import" label="Импорт" />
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
        {page === 'settings' && <SettingsPage />}
        {page === 'timetables' && (
          <TimetablesPage runs={runs} selectedRun={selectedRun} onSelectRun={selectRun} grid={grid} />
        )}
      </Container>
    </Box>
  );
}
