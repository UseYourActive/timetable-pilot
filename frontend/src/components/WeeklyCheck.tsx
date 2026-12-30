import { Alert, Box, Button, LinearProgress, Stack, Typography } from '@mui/material';
import { useMemo, useState } from 'react';
import type { ExamWeeklyCheck } from '../api/client';
import { counted, formatDay } from '../lib/format';
import { useShowMore } from './ShowMore';

interface Props {
  /** The answer of the server; missing while it loads or when it failed. */
  check?: ExamWeeklyCheck;
  error?: string;
}

/** Why the classes of an examiner are not known. Several possible teachers come first: staff can tell who is meant. */
const REASONS = [
  { reason: 'AMBIGUOUS', text: 'Името съвпада с няколко преподаватели в разписа' },
  { reason: 'NOT_FOUND', text: 'Името не е намерено в разписа' },
] as const;

function sentence(check: ExamWeeklyCheck): string {
  const timetable = `разписа „${check.timetableName ?? ''}“, публикуван на ${check.publishedAt ? formatDay(check.publishedAt) : ''}`;
  switch (check.state) {
    case 'CHECKED':
      return `Съобразен с ${timetable}: ${counted(check.classes, 'занятие', 'занятия')} в дните на сесията.`;
    case 'NO_CLASSES':
      // formatDay ends with „г.“, which is also the end of the sentence.
      return `В дните на сесията няма занятия от ${timetable}`;
    case 'NO_TIMETABLE':
      return 'Няма публикуван седмичен разпис. Изпитите не са сравнени със занятията.';
    case 'NOT_RECORDED':
      return 'Графикът е създаден преди сравнението със седмичния разпис. Генерирайте нов, за да бъдат взети предвид занятията.';
  }
}

/** The weekly timetable an exam schedule was planned around, and the examiners whose classes are not known (F6, F8, F15). */
export function WeeklyCheck({ check, error }: Props) {
  const [open, setOpen] = useState(false);
  const unchecked = useMemo(() => {
    const all = check?.uncheckedExaminers ?? [];
    return REASONS.flatMap(({ reason }) => all.filter((e) => e.reason === reason));
  }, [check]);
  const { visible, more } = useShowMore(unchecked.length);
  const shown = unchecked.slice(0, visible);

  return (
    <Stack component="section" aria-labelledby="weekly-check" spacing={2}>
      <Typography id="weekly-check" variant="subtitle1" component="h3">
        Седмичен разпис
      </Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {!check && !error && <LinearProgress aria-label="Зареждане на сравнението със седмичния разпис" />}
      {check && (
        <Alert severity={check.state === 'NO_TIMETABLE' ? 'warning' : 'info'} sx={{ overflowWrap: 'anywhere' }}>
          {sentence(check)}
        </Alert>
      )}
      {unchecked.length > 0 && (
        <Alert severity="warning">
          {counted(unchecked.length, 'изпитващ не е сравнен', 'изпитващи не са сравнени')} със седмичния разпис. Проверете
          занятията им сами.
          <Box sx={{ mt: 1 }}>
            <Button
              size="small"
              color="inherit"
              variant="outlined"
              aria-expanded={open}
              aria-controls={open ? 'unchecked-examiners' : undefined}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? 'Скрий имената' : 'Покажи имената'}
            </Button>
          </Box>
        </Alert>
      )}
      {open && unchecked.length > 0 && (
        <Stack id="unchecked-examiners" spacing={2}>
          {REASONS.map(({ reason, text }) => {
            const names = shown.filter((e) => e.reason === reason);
            if (names.length === 0) return null;
            const total = unchecked.filter((e) => e.reason === reason).length;
            return (
              <div key={reason}>
                <Typography id={`unchecked-${reason}`} variant="body2" color="text.secondary" gutterBottom>
                  {text} ({total}):
                </Typography>
                <Box
                  component="ul"
                  aria-labelledby={`unchecked-${reason}`}
                  sx={{
                    m: 0,
                    pl: 3,
                    display: 'grid',
                    columnGap: 4,
                    gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' },
                  }}
                >
                  {names.map((e) => (
                    <Typography key={e.name} component="li" variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                      {e.name}
                    </Typography>
                  ))}
                </Box>
              </div>
            );
          })}
          {more}
        </Stack>
      )}
    </Stack>
  );
}
