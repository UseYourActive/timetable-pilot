import UploadFileIcon from '@mui/icons-material/UploadFile';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  CircularProgress,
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
import { CardProgress } from '../components/CardProgress';
import { CourseProjectsTable } from '../components/CourseProjectsTable';
import { useShowMore } from '../components/ShowMore';
import { describeError } from '../lib/errors';
import { formatDateTime } from '../lib/format';

interface Props {
  datasets: DatasetSummary[];
  /** False while the list of datasets loads; it then shows a progress bar instead of the empty message. */
  loaded?: boolean;
  /** Why the list of datasets could not be loaded, in Bulgarian. */
  loadError?: string;
  onImported: (dataset: DatasetSummary) => void;
  /** Opens the page Generate, the next step after an import. */
  onGenerate: () => void;
}

/** What was read from the file, in one or two sentences; the notes themselves are open in the card of the dataset. */
function importedMessage({ name, teachers, lessons, warnings }: DatasetSummary): string {
  const counts = `${teachers} ${teachers === 1 ? 'преподавател' : 'преподаватели'}, ${lessons} ${lessons === 1 ? 'седмично занятие' : 'седмични занятия'}`;
  const notes = warnings.length === 0 ? 'Няма бележки по данните.' : 'Прегледайте бележките по данните по-долу, преди да генерирате разпис.';
  return `Данните „${name}“ са импортирани: ${counts}. ${notes}`;
}

/** The notes on the data of one import, in pages when there are many (D5.3). */
function Warnings({ warnings }: { warnings: string[] }) {
  const { visible, more } = useShowMore(warnings.length);
  return (
    <>
      <Typography component="ul" variant="body2" sx={{ m: 0 }}>
        {warnings.slice(0, visible).map((w) => (
          <li key={w}>{w}</li>
        ))}
      </Typography>
      {more}
    </>
  );
}

/** Import: upload the perfokarta JSON and see what it contains. */
export function ImportPage({ datasets, loaded = true, loadError, onImported, onGenerate }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [imported, setImported] = useState<DatasetSummary>();
  const [openNotes, setOpenNotes] = useState<string[]>([]);
  const [projects, setProjects] = useState<Record<string, CourseProject[]>>({});
  const [projectErrors, setProjectErrors] = useState<Record<string, string | undefined>>({});

  async function upload(file: File) {
    setBusy(true);
    setError(undefined);
    setImported(undefined);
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
      setImported(dataset);
      setOpenNotes([dataset.id]);
      // The name belongs to this file; the next one gets its own.
      setName('');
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
      <Paper sx={{ p: 2, position: 'relative' }}>
        {!loaded && !loadError && <CardProgress label="Зареждане на импортираните данни" />}
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" gutterBottom>
            Импорт на перфокарти
          </Typography>
          <Typography variant="body2">Изберете файл с перфокартите на факултета, за да ги заредите.</Typography>
        </Paper>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'center' } }}>
          <TextField label="Име (по избор)" value={name} onChange={(e) => setName(e.target.value)} />
          <Button
            variant="contained"
            component="label"
            startIcon={busy ? <CircularProgress size={16} color="inherit" aria-label="Импортиране" /> : <UploadFileIcon />}
            disabled={busy}
          >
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
        {imported && (
          <Alert
            severity="success"
            // On a phone the button goes under the text, which would get half the width beside it (D10.1).
            sx={{
              mt: 2,
              overflowWrap: 'anywhere',
              flexWrap: { xs: 'wrap', md: 'nowrap' },
              alignItems: { md: 'center' },
              '& .MuiAlert-action': { pt: { md: 0 } },
              '& .MuiAlert-message': { flex: { xs: '1 1 70%', md: '1 1 auto' } },
            }}
            action={
              <Button color="inherit" onClick={onGenerate} sx={{ whiteSpace: 'nowrap' }}>
                Към генериране
              </Button>
            }
          >
            {importedMessage(imported)}
          </Alert>
        )}
        {loadError && (
          <Alert severity="error" sx={{ mt: 2 }}>
            Импортираните данни не могат да бъдат заредени. {loadError}
          </Alert>
        )}
        {loaded && !loadError && datasets.length === 0 && (
          <Alert severity="info" sx={{ mt: 2 }}>
            Още няма импортирани данни. Изберете JSON файла с перфокартите; след импорта тук се вижда какво съдържа.
          </Alert>
        )}
      </Paper>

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
            <Accordion
              disableGutters
              expanded={openNotes.includes(d.id)}
              onChange={(_, open) =>
                setOpenNotes((current) => (open ? [...current, d.id] : current.filter((id) => id !== d.id)))
              }
            >
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                Бележки по данните ({d.warnings.length})
              </AccordionSummary>
              <AccordionDetails>
                <Warnings warnings={d.warnings} />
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
              {projects[d.id]?.length === 0 && <Alert severity="info">В тези данни няма курсови проекти.</Alert>}
              {projects[d.id]?.length > 0 && <CourseProjectsTable projects={projects[d.id]} />}
            </AccordionDetails>
          </Accordion>
        </Paper>
      ))}
    </Stack>
  );
}
