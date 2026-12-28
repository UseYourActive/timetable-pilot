import {
  Alert,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
} from '@mui/material';
import { useState } from 'react';
import { api, unwrap, type TimetableStatus } from '../api/client';
import { ChangeSummary } from './ChangeSummary';
import { describeError } from '../lib/errors';
import { formatDateTime, publicationLabel } from '../lib/format';

/** What the buttons need of a weekly timetable or an exam schedule. */
type Publishable = Pick<TimetableStatus, 'id' | 'status' | 'publication' | 'publishedAt' | 'cancelledAt'>;

interface Props {
  run: Publishable;
  /** An exam schedule (#39) instead of a weekly timetable. */
  exam?: boolean;
  /** Staff and admin may publish and cancel; visitors only see the state. */
  canPublish: boolean;
  onChanged: () => void;
}

type Action = 'publish' | 'cancel';

const QUESTION: Record<Action, { title: string; text: string; confirm: string }> = {
  publish: {
    title: 'Публикуване на разписа',
    text:
      'Разписът ще стане видим за всички без вход. Ако има публикуван разпис от същите данни, той ще бъде отменен.',
    confirm: 'Публикувай',
  },
  cancel: {
    title: 'Отмяна на разписа',
    text: 'Разписът вече няма да се вижда от посетителите. Запазва се и може да бъде прегледан от служителите.',
    confirm: 'Отмени разписа',
  },
};

const EXAM_QUESTION: Record<Action, { title: string; text: string; confirm: string }> = {
  publish: {
    title: 'Публикуване на изпитния график',
    text:
      'Графикът ще стане видим за всички без вход. Ако има публикуван график от същата сесия, той ще бъде отменен.',
    confirm: 'Публикувай',
  },
  cancel: {
    title: 'Отмяна на изпитния график',
    text: 'Графикът вече няма да се вижда от посетителите. Запазва се и може да бъде прегледан от служителите.',
    confirm: 'Отмени графика',
  },
};

/** The state of a timetable and, for staff, the buttons that fit it, each with a confirmation. */
export function PublicationActions({ run, canPublish, onChanged, exam = false }: Props) {
  const [asking, setAsking] = useState<Action>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const label = publicationLabel(run);

  const act = async (action: Action) => {
    setBusy(true);
    setError(undefined);
    try {
      const path = { timetableId: run.id };
      const examPath = { examScheduleId: run.id };
      if (exam) {
        unwrap(
          action === 'publish'
            ? await api.POST('/api/exam-schedules/{examScheduleId}/publish', { params: { path: examPath } })
            : await api.POST('/api/exam-schedules/{examScheduleId}/cancel', { params: { path: examPath } }),
        );
      } else {
        unwrap(
          action === 'publish'
            ? await api.POST('/api/timetables/{timetableId}/publish', { params: { path } })
            : await api.POST('/api/timetables/{timetableId}/cancel', { params: { path } }),
        );
      }
      setAsking(undefined);
      onChanged();
    } catch (e) {
      setError(
        describeError(e, {
          404: 'Разписът не е намерен. Обновете страницата.',
          409: 'Разписът вече е в друго състояние. Обновете страницата.',
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  const question = asking && (exam ? EXAM_QUESTION : QUESTION)[asking];
  const since =
    run.publication === 'PUBLISHED' ? run.publishedAt : run.publication === 'CANCELLED' ? run.cancelledAt : undefined;

  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
      {label && (
        <Chip
          label={since ? `${label} ${formatDateTime(since)}` : label}
          color={run.publication === 'PUBLISHED' ? 'success' : run.publication === 'CANCELLED' ? 'default' : 'warning'}
          variant={run.publication === 'PUBLISHED' ? 'filled' : 'outlined'}
        />
      )}
      {canPublish && run.publication === 'DRAFT' && run.status === 'SOLVED' && (
        <Button variant="contained" onClick={() => {
            setError(undefined);
            setAsking('publish');
          }}>
          Публикувай
        </Button>
      )}
      {canPublish && run.publication === 'PUBLISHED' && (
        <Button variant="outlined" color="error" onClick={() => {
            setError(undefined);
            setAsking('cancel');
          }}>
          Отмени публикуването
        </Button>
      )}
      {error && !asking && <Alert severity="error">{error}</Alert>}
      <Dialog open={!!question} onClose={() => !busy && setAsking(undefined)}>
        {question && (
          <>
            <DialogTitle>{question.title}</DialogTitle>
            <DialogContent>
              <DialogContentText>{question.text}</DialogContentText>
              {asking === 'publish' && !exam && run.publication === 'DRAFT' && <ChangeSummary timetableId={run.id} />}
              {error && (
                <Alert severity="error" sx={{ mt: 2 }}>
                  {error}
                </Alert>
              )}
            </DialogContent>
            <DialogActions>
              {/* design D6.2 exception: "Назад", because "Отказ" next to "Отмени публикуването" could mean either. */}
              <Button onClick={() => setAsking(undefined)} disabled={busy}>
                Назад
              </Button>
              <Button
                variant="contained"
                color={asking === 'cancel' ? 'error' : 'primary'}
                onClick={() => void act(asking!)}
                disabled={busy}
                startIcon={busy ? <CircularProgress size={16} color="inherit" aria-label="Изпълнява се" /> : undefined}
              >
                {busy ? (asking === 'cancel' ? 'Отменяне…' : 'Публикуване…') : question.confirm}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </Stack>
  );
}
