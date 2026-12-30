import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { api, unwrap, type LessonCancellation, type TimeGrid, type TimetableStatus } from '../api/client';
import { describeRefusal } from '../lib/errors';
import { formatDate, withReadableDates } from '../lib/format';
import { CancelClassDialog } from './CancelClassDialog';
import { CardProgress } from './CardProgress';
import { useShowMore } from './ShowMore';

interface Props {
  /** A solved timetable, published or a draft. The page gives each one a card of its own with `key`. */
  run: Pick<TimetableStatus, 'id' | 'publication' | 'version'>;
  grid: TimeGrid;
  /** After a class was marked or a record withdrawn: the sheets show other dates now. */
  onChanged: () => void;
}

/** "л. Бази от данни"; an import that was replaced may not have the class any more. */
const nameOf = (r: LessonCancellation) =>
  r.subject ? [r.typeLabel, r.subject].filter(Boolean).join(' ') : 'занятие, което вече не е в данните';

const timeOf = (r: LessonCancellation) => (r.end ? `${r.start} – ${r.end}` : r.start);

/** A record that applies gives the class back; one that does not is only removed. */
const verbOf = (r: LessonCancellation) => (r.applies ? 'Възстанови' : 'Премахни');

/** By date, then by first hour, as the server sorts them. */
const inOrder = (a: LessonCancellation, b: LessonCancellation) =>
  a.date.localeCompare(b.date) || a.start.localeCompare(b.start);

function RecordsTable({
  label,
  records,
  onWithdraw,
}: {
  label: string;
  records: LessonCancellation[];
  onWithdraw: (record: LessonCancellation) => void;
}) {
  const { visible, more } = useShowMore(records.length);
  const withReasons = records.some((r) => !r.applies);
  return (
    <>
      <TableContainer>
        <Table size="small" aria-label={label}>
          <TableHead>
            <TableRow>
              {['Дата', 'Час', 'Занятие', 'Преподавател', 'Групи'].map((h) => (
                <TableCell key={h}>{h}</TableCell>
              ))}
              {withReasons && <TableCell>Причина</TableCell>}
              <TableCell>Действие</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {records.slice(0, visible).map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  {formatDate(r.date)} ({r.dayLabel})
                </TableCell>
                <TableCell>{timeOf(r)}</TableCell>
                <TableCell>{nameOf(r)}</TableCell>
                <TableCell>{r.teacherName ?? '—'}</TableCell>
                <TableCell>{r.groups.join('; ') || '—'}</TableCell>
                {withReasons && <TableCell>{r.reason ? withReadableDates(r.reason) : '—'}</TableCell>}
                <TableCell>
                  <Button
                    size="small"
                    color="error"
                    aria-label={`${verbOf(r)}: ${nameOf(r)}, ${formatDate(r.date)}, ${r.start}`}
                    onClick={() => onWithdraw(r)}
                  >
                    {verbOf(r)}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {more}
    </>
  );
}

/** Asks before a record is withdrawn, and says why the server refused. */
function WithdrawDialog({
  record,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  record?: LessonCancellation;
  busy: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (record: LessonCancellation) => void;
}) {
  return (
    <Dialog open={!!record} onClose={() => !busy && onClose()} aria-labelledby="withdraw-cancellation-title">
      {record && (
        <>
          <DialogTitle id="withdraw-cancellation-title">
            {record.applies ? 'Възстановяване на занятие' : 'Премахване на отбелязване'}
          </DialogTitle>
          <DialogContent>
            <DialogContentText>
              {`${nameOf(record)}, ${formatDate(record.date)} (${record.dayLabel}), ${timeOf(record)}. `}
              {record.applies
                ? 'Занятието отново ще се вижда като провеждано на тази дата.'
                : 'Отбелязването, че занятието отпада на тази дата, ще бъде изтрито.'}
            </DialogContentText>
            {error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {error}
              </Alert>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose} disabled={busy}>
              Отказ
            </Button>
            <Button
              variant="contained"
              color="error"
              disabled={busy}
              onClick={() => onConfirm(record)}
              startIcon={busy ? <CircularProgress size={16} color="inherit" aria-label="Изпълнява се" /> : undefined}
            >
              {verbOf(record)}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}

/**
 * The weekly classes that are not held on one date (F2, #889), for staff: a published timetable gets new ones and
 * loses them again; a draft shows those of its data, so staff see before publishing which would no longer apply.
 */
export function CancelledClasses({ run, grid, onChanged }: Props) {
  const { id: timetableId, version } = run;
  const published = run.publication === 'PUBLISHED';
  const [records, setRecords] = useState<LessonCancellation[]>();
  // A new object asks for the list again; while it is not the one that has ended, the list is loading.
  const [request, setRequest] = useState({ version });
  if (request.version !== version) setRequest({ version });
  const [ended, setEnded] = useState<{ request: typeof request; error?: string }>();
  const loading = ended?.request !== request;
  const loadError = loading ? undefined : ended.error;
  const [marking, setMarking] = useState(false);
  const [asking, setAsking] = useState<LessonCancellation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const title = useRef<HTMLHeadingElement>(null);
  /** The withdrawn record, whose button is gone with it: the title takes the focus. */
  const [withdrawn, setWithdrawn] = useState<string>();

  useEffect(() => {
    let current = true;
    api
      .GET('/api/timetables/{timetableId}/lesson-cancellations', { params: { path: { timetableId } } })
      .then((r) => {
        if (!current) return;
        setRecords(unwrap(r));
        setEnded({ request });
      })
      .catch((e: unknown) => current && setEnded({ request, error: describeRefusal(e) }));
    return () => {
      current = false;
    };
  }, [timetableId, request]);

  useEffect(() => {
    if (withdrawn) title.current?.focus();
  }, [withdrawn]);

  /** Shows the change at once and reads the list again, which also drops an older answer still on its way. */
  function change(update: (list: LessonCancellation[]) => LessonCancellation[]) {
    setRecords((list) => list && update(list));
    setRequest({ version });
    onChanged();
  }

  async function withdraw(record: LessonCancellation) {
    setBusy(true);
    setError(undefined);
    try {
      const path = { timetableId, cancellationId: record.id };
      const result = await api.DELETE('/api/timetables/{timetableId}/lesson-cancellations/{cancellationId}', {
        params: { path },
      });
      // A success has no body (204), which `unwrap` would take for a failure.
      if (!result.response.ok) unwrap(result);
      setAsking(undefined);
      setWithdrawn(record.id);
      change((list) => list.filter((r) => r.id !== record.id));
    } catch (e) {
      setError(describeRefusal(e));
    } finally {
      setBusy(false);
    }
  }

  const ask = (record: LessonCancellation) => {
    setError(undefined);
    setAsking(record);
  };

  // A draft has a card only when there is something to say about it.
  if (!published && !records?.length && !loadError) return null;

  const open = records?.filter((r) => !r.applies) ?? [];
  const applied = records?.filter((r) => r.applies) ?? [];
  return (
    <Paper component="section" aria-labelledby="cancelled-classes-title" sx={{ p: 2, position: 'relative' }}>
      {loading && <CardProgress label="Зареждане на отпадналите занятия" />}
      <Typography id="cancelled-classes-title" variant="h6" component="h2" gutterBottom ref={title} tabIndex={-1}>
        Отпаднали занятия
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 640, mb: 2 }}>
        {published
          ? 'Седмични занятия, които няма да се проведат на определена дата. Посетителите виждат „Отпада на …“ в разписа.'
          : 'Отбелязаните занятия важат за всички разписи от същите данни. Вижте кои няма да важат след публикуване.'}
      </Typography>
      {loadError && (
        <Alert
          severity="error"
          sx={{ mb: records?.length ? 2 : 0 }}
          action={
            <Button color="inherit" onClick={() => setRequest({ version })}>
              Опитай отново
            </Button>
          }
        >
          Отпадналите занятия не могат да бъдат заредени. {loadError}
        </Alert>
      )}
      {records?.length === 0 && !loadError && (
        <Alert severity="info">
          Няма отпаднали занятия. Натиснете „Отбележи отпаднало занятие“, когато занятие няма да се проведе.
        </Alert>
      )}
      {open.length > 0 && (
        <>
          <Typography variant="subtitle1" component="h3">
            За ново решение
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 640, mb: 1 }}>
            Тези отбелязвания не важат за този разпис. Премахнете ги{published ? ' или отбележете занятието отново' : ''}.
          </Typography>
          <RecordsTable label="За ново решение" records={open} onWithdraw={ask} />
        </>
      )}
      {applied.length > 0 && (
        <>
          {open.length > 0 && (
            <Typography variant="subtitle1" component="h3" sx={{ mt: 2 }}>
              Отпадат
            </Typography>
          )}
          <RecordsTable label="Отпадат" records={applied} onWithdraw={ask} />
        </>
      )}
      {published && (
        <Button variant="contained" sx={{ mt: 2 }} disabled={!records} onClick={() => setMarking(true)}>
          Отбележи отпаднало занятие
        </Button>
      )}
      <CancelClassDialog
        open={marking}
        timetableId={timetableId}
        grid={grid}
        records={records ?? []}
        onClose={() => setMarking(false)}
        onMarked={(record) => change((list) => [...list.filter((r) => r.id !== record.id), record].sort(inOrder))}
      />
      <WithdrawDialog
        record={asking}
        busy={busy}
        error={error}
        onClose={() => setAsking(undefined)}
        onConfirm={(record) => void withdraw(record)}
      />
    </Paper>
  );
}
