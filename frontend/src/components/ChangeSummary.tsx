import { Alert, CircularProgress, Stack, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { api, unwrap, type Schemas } from '../api/client';
import { formatDateTime } from '../lib/format';

type Changes = Schemas['TimetableChanges'];

interface Props {
  /** The draft about to be published. */
  timetableId: string;
}

/** What the server answered, with the timetable it belongs to: it is never shown for another one. */
type Answer = { timetableId: string } & (
  | { kind: 'failed' }
  | { kind: 'ready'; changes: Changes; againstCreatedAt?: string }
);

/** Picks the singular or the plural form for a count. */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "N classes change for M teachers and K groups", in Bulgarian, as one sentence. */
export function changeSentence(changes: Pick<Changes, 'changed' | 'teachers' | 'groups'>): string {
  if (changes.changed === 0) return 'Нито едно занятие не се променя.';
  const verb = changes.changed === 1 ? 'се променя' : 'се променят';
  return (
    `${count(changes.changed, 'занятие', 'занятия')} ${verb} за ` +
    `${count(changes.teachers, 'преподавател', 'преподаватели')} и ${count(changes.groups, 'група', 'групи')}.`
  );
}

/**
 * The size of a correction before publishing (F2, F14): the totals of
 * `GET /api/timetables/{timetableId}/changes`, compared with the source of a re-solve or else with
 * the published timetable of the dataset. Loads once for each timetable; never blocks publishing.
 */
export function ChangeSummary({ timetableId }: Props) {
  const [answer, setAnswer] = useState<Answer>();

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const changes = unwrap(
          await api.GET('/api/timetables/{timetableId}/changes', { params: { path: { timetableId } } }),
        );
        let againstCreatedAt: string | undefined;
        if (changes.against) {
          try {
            const other = unwrap(
              await api.GET('/api/timetables/{timetableId}', { params: { path: { timetableId: changes.against } } }),
            );
            againstCreatedAt = other.createdAt;
          } catch {
            // The totals matter more than the time of the other timetable.
          }
        }
        if (live) setAnswer({ timetableId, kind: 'ready', changes, againstCreatedAt });
      } catch {
        if (live) setAnswer({ timetableId, kind: 'failed' });
      }
    })();
    return () => {
      live = false;
    };
  }, [timetableId]);

  if (answer?.timetableId !== timetableId) {
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 2 }}>
        <CircularProgress size={16} aria-label="Изчисляване на промените" />
        <Typography variant="body2">Изчисляване на промените…</Typography>
      </Stack>
    );
  }
  if (answer.kind === 'failed') {
    return (
      <Alert severity="warning" sx={{ mt: 2 }}>
        Промените не можаха да бъдат изчислени. Публикуването остава възможно.
      </Alert>
    );
  }
  const { changes, againstCreatedAt } = answer;
  if (!changes.against) {
    return (
      <Typography sx={{ mt: 2 }} data-testid="change-summary">
        Това е първият публикуван разпис от тези данни; няма с какво да се сравни.
      </Typography>
    );
  }
  return (
    <Stack sx={{ mt: 2 }} spacing={0.5} data-testid="change-summary">
      <Typography sx={{ fontWeight: 500 }}>{changeSentence(changes)}</Typography>
      <Typography variant="body2" color="text.secondary">
        {againstCreatedAt
          ? `Сравнено с разписа, създаден на ${formatDateTime(againstCreatedAt)}`
          : 'Сравнено с предишния разпис от тези данни.'}
      </Typography>
    </Stack>
  );
}
