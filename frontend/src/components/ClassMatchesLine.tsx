import { Alert, CircularProgress, Stack, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { api, unwrap, type ClassMatches } from '../api/client';
import { matchSentence } from '../lib/startFrom';

interface Props {
  /** The older timetable the run would start from. */
  timetableId: string;
  /** The data the run would plan. */
  datasetId: string;
  /** The data has part-time classes, which never keep their place. */
  partTime: boolean;
}

/** What the server answered, with the question it belongs to: it is never shown for another choice (#518). */
type Answer = { question: string; matches: ClassMatches | 'failed' };

/** How many weekly classes a start from an older timetable would recognise (F2); never blocks the start. */
export function ClassMatchesLine({ timetableId, datasetId, partTime }: Props) {
  const [answer, setAnswer] = useState<Answer>();
  const question = `${timetableId} ${datasetId}`;

  useEffect(() => {
    let live = true;
    const keep = (matches: Answer['matches']) => live && setAnswer({ question, matches });
    void api
      .GET('/api/timetables/{timetableId}/class-matches', { params: { path: { timetableId }, query: { datasetId } } })
      .then((r) => keep(unwrap(r)))
      .catch(() => keep('failed'));
    return () => {
      live = false;
    };
  }, [question, timetableId, datasetId]);

  const matches = answer?.question === question ? answer.matches : undefined;
  if (matches === 'failed') {
    return (
      <Alert severity="warning" sx={{ mt: 2 }}>
        Разпознатите занятия не можаха да бъдат преброени. Генерирането остава възможно.
      </Alert>
    );
  }
  return (
    <Stack direction="row" spacing={1} role="status" sx={{ alignItems: 'center', mt: 2 }}>
      {!matches && <CircularProgress size={16} aria-label="Преброяване на разпознатите занятия" />}
      <Typography variant="body2">
        {matches
          ? `${matchSentence(matches)}${partTime ? ' Задочните занятия се планират отначало.' : ''}`
          : 'Преброяване на разпознатите занятия…'}
      </Typography>
    </Stack>
  );
}
