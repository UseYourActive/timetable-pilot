import UploadFileIcon from '@mui/icons-material/UploadFile';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  LinearProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useState } from 'react';
import { api, unwrap, type CourseProject, type DatasetSummary, type PerfokartaExport } from '../api/client';
import { describeError } from '../lib/errors';
import { formatDateTime } from '../lib/format';

interface Props {
  datasets: DatasetSummary[];
  /** False while the list of datasets loads; it then shows a progress bar instead of the empty message. */
  loaded?: boolean;
  /** Why the list of datasets could not be loaded, in Bulgarian. */
  loadError?: string;
  onImported: (dataset: DatasetSummary) => void;
}

/** Import: upload the perfokarta JSON and see what it contains. */
export function ImportPage({ datasets, loaded = true, loadError, onImported }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [projects, setProjects] = useState<Record<string, CourseProject[]>>({});
  const [projectErrors, setProjectErrors] = useState<Record<string, string | undefined>>({});

  async function upload(file: File) {
    setBusy(true);
    setError(undefined);
    let body: PerfokartaExport;
    try {
      body = JSON.parse(await file.text()) as PerfokartaExport;
    } catch {
      setError('Файлът не е JSON. Изберете експорта на перфокартите (файл .json) и опитайте отново.');
      setBusy(false);
      return;
    }
    try {
      const dataset = unwrap(
        await api.POST('/api/datasets', { body, params: { query: { name: name || file.name } } }),
      );
      onImported(dataset);
    } catch (e) {
      setError(`Данните не са импортирани. ${describeError(e, { 400: 'Сървърът не прие файла. Проверете, че е експортът на перфокартите.' })}`);
    } finally {
      setBusy(false);
    }
  }

  async function loadProjects(datasetId: string) {
    if (projects[datasetId]) return;
    setProjectErrors((current) => ({ ...current, [datasetId]: undefined }));
    try {
      const list = unwrap(
        await api.GET('/api/datasets/{datasetId}/course-projects', { params: { path: { datasetId } } }),
      );
      setProjects((current) => ({ ...current, [datasetId]: list }));
    } catch (e) {
      setProjectErrors((current) => ({
        ...current,
        [datasetId]: `Курсовите проекти не могат да бъдат заредени. ${describeError(e)}`,
      }));
    }
  }

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 2 }}>
        <Typography variant="h6" gutterBottom>
          Импорт на перфокарти
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'center' }}>
          <TextField label="Име (по избор)" value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="contained" component="label" startIcon={<UploadFileIcon />} disabled={busy}>
            {busy ? 'Зарежда се…' : 'Избери JSON файл'}
            <input
              hidden
              type="file"
              accept="application/json,.json"
              data-testid="file-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = '';
              }}
            />
          </Button>
        </Stack>
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </Paper>

      {loadError && <Alert severity="error">Импортираните данни не могат да бъдат заредени. {loadError}</Alert>}
      {!loaded && !loadError && <LinearProgress aria-label="Зареждане на импортираните данни" />}
      {loaded && !loadError && datasets.length === 0 && (
        <Alert severity="info">
          Още няма импортирани данни. Изберете JSON файла с перфокартите; след импорта тук се вижда какво съдържа.
        </Alert>
      )}

      {datasets.map((d) => (
        <Paper key={d.id} sx={{ p: 2 }}>
          <Typography variant="subtitle1">
            <b>{d.name}</b> — {formatDateTime(d.importedAt)}
          </Typography>
          {/* Eight columns are wider than a phone: the table scrolls in its card, not the page (D5.4). */}
          <Box sx={{ overflowX: 'auto', my: 1 }}>
            <Table sx={{ maxWidth: 900 }}>
              <TableHead>
                <TableRow>
                  {['Преподаватели', 'Перфокарти', 'Редове', 'Редовно', 'Задочно', 'Седмични занятия', 'Курсови проекти', 'Заетости'].map(
                    (h) => (
                      <TableCell key={h} align="right">
                        {h}
                      </TableCell>
                    ),
                  )}
                </TableRow>
              </TableHead>
              <TableBody>
                <TableRow>
                  {[d.teachers, d.perfokartas, d.rows, d.fullTimeRows, d.partTimeRows, d.lessons, d.courseProjects, d.memberships].map(
                    (v, i) => (
                      <TableCell key={i} align="right">
                        {v}
                      </TableCell>
                    ),
                  )}
                </TableRow>
              </TableBody>
            </Table>
          </Box>
          {d.warnings.length > 0 && (
            <Accordion disableGutters>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                Бележки по данните ({d.warnings.length})
              </AccordionSummary>
              <AccordionDetails>
                <Typography component="ul" variant="body2" sx={{ m: 0 }}>
                  {d.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </Typography>
              </AccordionDetails>
            </Accordion>
          )}
          <Accordion disableGutters onChange={(_, open) => open && void loadProjects(d.id)}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              Курсови проекти ({d.courseProjects}) — не се разпределят в седмичния разпис
            </AccordionSummary>
            <AccordionDetails>
              {projectErrors[d.id] && <Alert severity="error">{projectErrors[d.id]}</Alert>}
              {!projects[d.id] && !projectErrors[d.id] && <LinearProgress aria-label="Зареждане на курсовите проекти" />}
              <Box sx={{ overflowX: 'auto' }}>
                <Table>
                  <TableHead>
                    <TableRow>
                      {['Дисциплина', 'Преподавател', 'Специалност', 'Курс', 'Група', 'Език', 'Зала'].map((h) => (
                        <TableCell key={h} align="right">
                        {h}
                      </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(projects[d.id] ?? []).map((p, i) => (
                      <TableRow key={i}>
                        <TableCell>{p.discipline}</TableCell>
                        <TableCell>{p.teacherName}</TableCell>
                        <TableCell>{p.specialty}</TableCell>
                        <TableCell>{p.course}</TableCell>
                        <TableCell>{p.group}</TableCell>
                        <TableCell>{p.language}</TableCell>
                        <TableCell>{p.room}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            </AccordionDetails>
          </Accordion>
        </Paper>
      ))}
    </Stack>
  );
}
