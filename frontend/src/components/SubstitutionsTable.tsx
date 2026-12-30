import { Alert, Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material';
import type { Schemas } from '../api/client';
import { formatDate } from '../lib/format';
import { useShowMore } from './ShowMore';

type SubstitutionNeed = Schemas['SubstitutionNeed'];

const STATUS: Record<SubstitutionNeed['status'], { label: string; color: 'error' | 'default' | 'info' }> = {
  NEEDED: { label: 'нужен заместник', color: 'error' },
  NO_CLASS: { label: 'няма занятия', color: 'default' },
  OUTSIDE_TERM: { label: 'извън семестъра', color: 'info' },
};

/** A class recorded as not held on the date (F2, #889) needs nobody to cover it. */
const CANCELLED = { label: 'отпада', color: 'default' } as const;

/** What the last column says about one line. */
const statusOf = (need: SubstitutionNeed) => (need.cancelled ? CANCELLED : STATUS[need.status]);

/** Dated absences: the classes another teacher has to cover on those dates. */
export function SubstitutionsTable({ needs }: { needs: SubstitutionNeed[] }) {
  const { visible, more } = useShowMore(needs.length);
  if (needs.length === 0) {
    return <Alert severity="success">Няма отсъствия с дати.</Alert>;
  }
  // The table scrolls inside its card on a narrow screen instead of widening the page (WCAG 1.4.10).
  return (
    <>
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            {['Дата', 'Седм.', 'Преподавател', 'Отсъствие', 'Занятие', 'Час', 'Зала', 'Групи', ''].map((h) => (
              <TableCell key={h} align={h === 'Седм.' ? 'right' : 'left'}>
                {h}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {needs.slice(0, visible).map((n, i) => (
            <TableRow key={i}>
              <TableCell>
                {formatDate(n.date)} ({n.dayLabel})
              </TableCell>
              <TableCell align="right">{n.week || '—'}</TableCell>
              <TableCell>{n.teacherName}</TableCell>
              <TableCell>
                {n.from}–{n.to} {n.reason}
              </TableCell>
              <TableCell>{n.subject ? `${n.typeLabel} ${n.subject}` : '—'}</TableCell>
              <TableCell>{n.start ? `${n.start}–${n.end}` : '—'}</TableCell>
              <TableCell>{n.room ?? '—'}</TableCell>
              <TableCell>{n.groups.join('; ')}</TableCell>
              <TableCell>
                <Chip size="small" color={statusOf(n).color} label={statusOf(n).label} />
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
