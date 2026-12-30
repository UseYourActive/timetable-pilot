import { Alert, Button, MenuItem, Stack, TextField } from '@mui/material';
import { memo, useEffect, useState } from 'react';
import { api, unwrap, type DatasetSummary, type ExamProposal } from '../api/client';
import { describeError } from '../lib/errors';
import { newChoice, type ProposalChoice } from '../lib/exams';
import { formatDateTime } from '../lib/format';
import { CardProgress } from './CardProgress';
import { ExamProposalTable, type SetChoice } from './ExamProposalTable';

type Semester = ExamProposal['semester'];

interface Props {
  /** The list with its ticks and edits; undefined until the exams of the chosen data are read. */
  choice: ProposalChoice | undefined;
  onChoice: SetChoice;
}

/**
 * Exams from the imported perfokartas: the choice of the dataset and the semester, and their list. Each
 * answer is kept with the request it belongs to, so a late one for an earlier choice never appears.
 */
export const ExamProposalPicker = memo(function ExamProposalPicker({ choice, onChoice }: Props) {
  const [datasets, setDatasets] = useState<DatasetSummary[]>();
  const [datasetsError, setDatasetsError] = useState<string>();
  const [datasetsAttempt, setDatasetsAttempt] = useState(0);
  const [chosen, setChosen] = useState('');
  const [semester, setSemester] = useState<Semester>('ZIMEN');
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<{ key: string; error: string }>();

  useEffect(() => {
    let current = true;
    api
      .GET('/api/datasets')
      .then((r) => {
        const read = unwrap(r);
        if (current) setDatasets(read);
      })
      .catch((e: unknown) => current && setDatasetsError(describeError(e)));
    return () => {
      current = false;
    };
  }, [datasetsAttempt]);

  // The server lists the newest first.
  const datasetId = chosen || datasets?.[0]?.id || '';
  const key = `${datasetId}/${semester}/${attempt}`;

  useEffect(() => {
    if (!datasetId) return;
    let current = true;
    api
      .GET('/api/datasets/{datasetId}/exam-proposal', { params: { path: { datasetId }, query: { semester } } })
      .then((r) => {
        const read = unwrap(r);
        if (current) onChoice(newChoice(read));
      })
      .catch((e: unknown) => current && setFailed({ key, error: describeError(e) }));
    return () => {
      current = false;
    };
  }, [datasetId, semester, key, onChoice]);

  const error = failed?.key === key ? failed.error : undefined;

  if (datasetsError) {
    return (
      <Alert
        severity="error"
        action={
          <Button
            color="inherit"
            onClick={() => {
              setDatasetsError(undefined);
              setDatasetsAttempt((n) => n + 1);
            }}
          >
            Опитай отново
          </Button>
        }
      >
        Импортираните данни не могат да бъдат заредени. {datasetsError}
      </Alert>
    );
  }
  if (datasets?.length === 0) {
    return (
      <Alert severity="info">Няма импортирани данни. Първо импортирайте перфокарти в раздела „Импорт“.</Alert>
    );
  }
  return (
    // With a real gap the loading bar, which lies over the card, takes no space, so nothing moves (D9.2).
    <Stack spacing={2} useFlexGap>
      {!datasets && <CardProgress label="Зареждане на импортираните данни" />}
      {datasets && !choice && !error && <CardProgress label="Зареждане на предложените изпити" />}
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <TextField
          select
          size="small"
          label="Импорт"
          value={datasetId}
          disabled={!datasets}
          onChange={(e) => {
            onChoice(undefined);
            setChosen(e.target.value);
          }}
          // A fixed width: the name must not move the semester when it arrives (D9.2).
          sx={{ width: { md: 440 }, '& .MuiSelect-select.MuiSelect-select': { whiteSpace: 'normal' } }}
        >
          {(datasets ?? []).map((d) => (
            <MenuItem key={d.id} value={d.id} sx={{ whiteSpace: 'normal' }}>
              {d.name} ({formatDateTime(d.importedAt)})
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Семестър"
          value={semester}
          disabled={!datasets}
          onChange={(e) => {
            onChoice(undefined);
            setSemester(e.target.value as Semester);
          }}
          sx={{ minWidth: { md: 160 } }}
        >
          <MenuItem value="ZIMEN">зимен</MenuItem>
          <MenuItem value="LETEN">летен</MenuItem>
        </TextField>
      </Stack>
      {error && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={() => setAttempt((n) => n + 1)}>
              Опитай отново
            </Button>
          }
        >
          Изпитите не могат да бъдат заредени. {error}
        </Alert>
      )}
      {choice?.proposal.exams.length === 0 && (
        <Alert severity="info">
          В тези данни няма лекции в редовно обучение за избрания семестър. Изберете друг семестър или друг импорт.
        </Alert>
      )}
      {choice && choice.proposal.exams.length > 0 && (
        // A new proposal starts with its own filters.
        <ExamProposalTable key={key} choice={choice} onChoice={onChoice} />
      )}
    </Stack>
  );
});
