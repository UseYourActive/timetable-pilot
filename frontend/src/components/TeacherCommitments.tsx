import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, unwrap, type TeacherWeeklyCommitments, type WeeklyCommitment } from '../api/client';
import { failure } from '../lib/errors';
import { WEEKDAYS } from '../lib/format';

/** What the server keeps a decision by: entries of a teacher with the same day and hours share it. */
const keyOf = (teacher: string, { day, from, to }: WeeklyCommitment) => `${teacher}/${day}/${from}/${to}`;

const timeOf = ({ day, from, to }: WeeklyCommitment) => `${WEEKDAYS[day]}, ${from}–${to}`;

/** The list with the stored decision for one teacher, day and hours; councils keep blocking. */
function decided(all: TeacherWeeklyCommitments[], key: string, lifted: boolean): TeacherWeeklyCommitments[] {
  return all.map((t) => ({
    ...t,
    commitments: t.commitments.map((c) => (c.liftable && keyOf(t.teacher, c) === key ? { ...c, lifted } : c)),
  }));
}

/** One commitment. `wanted` is the decision on its way to the server; without it the stored one counts. */
function CommitmentRow({
  commitment,
  wanted,
  error,
  onDecide,
}: {
  commitment: WeeklyCommitment;
  wanted?: boolean;
  error?: string;
  onDecide: (lifted: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const used = useRef(false);
  const saving = wanted !== undefined;

  // A disabled switch loses the focus; give it back unless the user went on meanwhile.
  useEffect(() => {
    if (saving || !used.current) return;
    used.current = false;
    if (document.activeElement === document.body) input.current?.focus();
  }, [saving]);

  return (
    <TableRow>
      <TableCell sx={{ overflowWrap: 'anywhere' }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {timeOf(commitment)}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {commitment.kind}
        </Typography>
        {commitment.notes.map((note) => (
          <Typography key={note} variant="body2" sx={{ whiteSpace: 'pre-line', mt: 0.5 }}>
            {note}
          </Typography>
        ))}
        {error && (
          <Alert severity="error" sx={{ mt: 1 }}>
            {error}
          </Alert>
        )}
      </TableCell>
      <TableCell sx={{ verticalAlign: 'top', whiteSpace: { md: 'nowrap' } }}>
        {commitment.liftable ? (
          <Switch
            checked={wanted ?? commitment.lifted}
            disabled={saving}
            onChange={(e) => {
              used.current = true;
              onDecide(e.target.checked);
            }}
            slotProps={{ input: { ref: input, 'aria-label': `Не е заетост: ${timeOf(commitment)}` } }}
          />
        ) : (
          <Typography variant="body2" color="text.secondary">
            винаги заето
          </Typography>
        )}
      </TableCell>
    </TableRow>
  );
}

/**
 * What the perfokarta says about the chosen teacher (F6, R11): the weekly commitments with their notes. Some
 * teachers enter there the hours they ask for, so staff can decide „Не е заетост“, which is stored at once. The
 * component stays on the page while the teacher changes, so a late answer still finds its entry.
 *
 * `children` is what stands below the list. It waits for the first answer, also a failed one, so the list does not
 * push it down under the mouse (D9.2); while the list is loaded again after a failure it stays.
 */
export function TeacherCommitments({ teacher, children }: { teacher: string | null; children?: ReactNode }) {
  const [all, setAll] = useState<TeacherWeeklyCommitments[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  // Both by keyOf, because several switches can be on their way at once.
  const [wanted, setWanted] = useState<Partial<Record<string, boolean>>>({});
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({});

  useEffect(() => {
    let live = true;
    api
      .GET('/api/teacher-commitments')
      .then((r) => {
        if (!live) return;
        setAll(unwrap(r));
        setState('ready');
      })
      .catch(() => live && setState('failed'));
    return () => {
      live = false;
    };
  }, [attempt]);

  async function decide(owner: string, commitment: WeeklyCommitment, lifted: boolean) {
    const key = keyOf(owner, commitment);
    const { day, from, to } = commitment;
    setWanted((w) => ({ ...w, [key]: lifted }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    try {
      const saved = unwrap(
        await api.PUT('/api/teacher-commitments', { body: { teacher: owner, day, from, to, lifted } }),
      );
      setAll((list) => decided(list, key, saved.lifted));
    } catch (e) {
      setErrors((others) => ({ ...others, [key]: failure('Не е записано.', e) }));
    } finally {
      setWanted((w) => ({ ...w, [key]: undefined }));
    }
  }

  if (teacher === null) return null;
  const answered = state !== 'loading' || attempt > 0;
  // The server cuts outer spaces from the names of the commitments, not from those of the teachers.
  const name = teacher.trim();
  const commitments = all.find((t) => t.teacher === name)?.commitments ?? [];

  return (
    <>
      <Box component="section" aria-labelledby="teacher-commitments" sx={{ maxWidth: 640 }}>
        <Typography id="teacher-commitments" variant="subtitle1" component="h3" gutterBottom>
          От перфокартата
        </Typography>
        {state === 'loading' && <LinearProgress aria-label="Зареждане на заетостите от перфокартата" />}
        {state === 'failed' && (
          <Alert
            severity="error"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  setState('loading');
                  setAttempt((n) => n + 1);
                }}
              >
                Опитай отново
              </Button>
            }
          >
            Заетостите от перфокартата не могат да се заредят. Сървърът не отговаря или върна грешка.
          </Alert>
        )}
        {state === 'ready' && commitments.length === 0 && (
          // design D9.1 exception: a result, there is nothing to do next.
          <Alert severity="info">Няма седмични заетости от перфокартата.</Alert>
        )}
        {state === 'ready' && commitments.length > 0 && (
          <Stack spacing={1}>
            {commitments.some((c) => c.liftable) && (
              <Typography variant="body2">
                „Не е заетост“ само освобождава часовете за следващото генериране и се записва веднага. Ако
                преподавателят може да преподава само тогава, отбележете останалите часове в мрежата като „Невъзможно“, а
                часовете, които желае – като „Предпочитано“.
              </Typography>
            )}
            <Table aria-labelledby="teacher-commitments">
              <TableHead>
                <TableRow>
                  <TableCell>Заетост</TableCell>
                  <TableCell sx={{ whiteSpace: { md: 'nowrap' } }}>Не е заетост</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {commitments.map((c) => {
                  const key = keyOf(name, c);
                  return (
                    <CommitmentRow
                      key={`${key}/${c.kind}`}
                      commitment={c}
                      wanted={c.liftable ? wanted[key] : undefined}
                      error={c.liftable ? errors[key] : undefined}
                      onDecide={(lifted) => void decide(name, c, lifted)}
                    />
                  );
                })}
              </TableBody>
            </Table>
          </Stack>
        )}
      </Box>
      {answered && children}
    </>
  );
}
