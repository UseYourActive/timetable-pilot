import UploadFileIcon from '@mui/icons-material/UploadFile';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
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
import { formatDateTime } from '../lib/format';

interface Props {
  datasets: DatasetSummary[];
  onImported: (dataset: DatasetSummary) => void;
}

/** Import: upload the perfokarta JSON and see what it contains. */
export function ImportPage({ datasets, onImported }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [projects, setProjects] = useState<Record<string, CourseProject[]>>({});

  async function upload(file: File) {
    setBusy(true);
    setError(undefined);
    try {
      const body = JSON.parse(await file.text()) as PerfokartaExport;
      const dataset = unwrap(
        await api.POST('/api/datasets', { body, params: { query: { name: name || file.name } } }),
      );
      onImported(dataset);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function loadProjects(datasetId: string) {
    if (projects[datasetId]) return;
    const list = unwrap(
      await api.GET('/api/datasets/{datasetId}/course-projects', { params: { path: { datasetId } } }),
    );
    setProjects((current) => ({ ...current, [datasetId]: list }));
  }

  return (
    <Stack spacing={3}>
      <Paper sx={{ p: 2 }}>
        <Typography variant="h6" gutterBottom>
          Импорт на перфокарти
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'center' }}>
          <TextField size="small" label="Име (по избор)" value={name} onChange={(e) => setName(e.target.value)} />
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

      {datasets.map((d) => (
        <Paper key={d.id} sx={{ p: 2 }}>
          <Typography variant="subtitle1">
            <b>{d.name}</b> — {formatDateTime(d.importedAt)}
          </Typography>
          <Table size="small" sx={{ my: 1, maxWidth: 900 }}>
            <TableHead>
              <TableRow>
                {['Преподаватели', 'Перфокарти', 'Редове', 'Редовно', 'Задочно', 'Седмични занятия', 'Курсови проекти', 'Заетости'].map(
                  (h) => (
                    <TableCell key={h}>{h}</TableCell>
                  ),
                )}
              </TableRow>
            </TableHead>
            <TableBody>
              <TableRow>
                {[d.teachers, d.perfokartas, d.rows, d.fullTimeRows, d.partTimeRows, d.lessons, d.courseProjects, d.memberships].map(
                  (v, i) => (
                    <TableCell key={i}>{v}</TableCell>
                  ),
                )}
              </TableRow>
            </TableBody>
          </Table>
          {d.warnings.length > 0 && (
            <Accordion disableGutters>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                Бележки по данните ({d.warnings.length})
              </AccordionSummary>
              <AccordionDetails>
                <Box component="ul" sx={{ m: 0, fontSize: 13 }}>
                  {d.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </Box>
              </AccordionDetails>
            </Accordion>
          )}
          <Accordion disableGutters onChange={(_, open) => open && void loadProjects(d.id)}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              Курсови проекти ({d.courseProjects}) — не се разпределят в седмичния разпис
            </AccordionSummary>
            <AccordionDetails>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    {['Дисциплина', 'Преподавател', 'Специалност', 'Курс', 'Група', 'Език', 'Зала'].map((h) => (
                      <TableCell key={h}>{h}</TableCell>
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
            </AccordionDetails>
          </Accordion>
        </Paper>
      ))}
    </Stack>
  );
}
