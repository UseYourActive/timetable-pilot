import {
  Alert,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useMemo } from 'react';
import type { IgnoredWish } from '../api/client';
import { withReadableDates } from '../lib/format';
import { useShowMore } from './ShowMore';

interface Props {
  /** The answer of the server; missing while it loads or when it failed. */
  wishes?: IgnoredWish[];
  error?: string;
}

/** The teacher wishes a solved exam schedule does not meet, each with its exam and the reason (F9, F15). */
export function IgnoredWishes({ wishes, error }: Props) {
  const { missed, withoutExam } = useMemo(() => {
    const all = wishes ?? [];
    return {
      missed: all
        .filter((w) => w.exam)
        .map((w) => ({
          wish: withReadableDates(w.wish),
          exam: withReadableDates(w.exam ?? ''),
          reason: withReadableDates(w.reason),
        })),
      withoutExam: [...new Set(all.filter((w) => !w.exam).map((w) => w.teacher))],
    };
  }, [wishes]);
  const { visible, more } = useShowMore(missed.length);

  return (
    <Stack component="section" aria-labelledby="ignored-wishes" spacing={2}>
      <Typography id="ignored-wishes" variant="subtitle1" component="h3">
        Неспазени желания на преподаватели
      </Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {!wishes && !error && <LinearProgress aria-label="Зареждане на неспазените желания" />}
      {wishes?.length === 0 && <Alert severity="success">Всички желания на преподавателите са спазени.</Alert>}
      {withoutExam.length > 0 && (
        <Alert severity="warning">
          Тези преподаватели нямат изпит в сесията. Проверете имената: {withoutExam.join(', ')}.
        </Alert>
      )}
      {missed.length > 0 && (
        <div>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Желание</TableCell>
                  <TableCell>Изпит</TableCell>
                  <TableCell>Причина</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {missed.slice(0, visible).map((w, i) => (
                  <TableRow key={i}>
                    <TableCell>{w.wish}</TableCell>
                    <TableCell>{w.exam}</TableCell>
                    <TableCell>{w.reason}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          {more}
        </div>
      )}
    </Stack>
  );
}
