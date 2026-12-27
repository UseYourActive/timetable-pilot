import UploadFileIcon from '@mui/icons-material/UploadFile';
import { Alert, Button, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { api, ApiError, unwrap, type Schemas } from '../api/client';
import { describeError } from '../lib/errors';
import {
  FORM_LABEL,
  KIND_LABEL,
  parseSessionDocument,
  validateSession,
  withSettings,
  type ExamSessionInput,
  type SessionFields,
} from '../lib/exams';
import { parseHolidays } from '../lib/format';

interface Props {
  onImported: (session: Schemas['ExamSessionSummary']) => void;
}

/**
 * A new exam session: the staff choose the session file (exams, settings and teacher wishes), check
 * and change its dates, the smallest number of days between two exams of a group and the days
 * without exams, and import it. Each wrong value is explained at its field.
 */
export function ExamSessionForm({ onImported }: Props) {
  const [doc, setDoc] = useState<ExamSessionInput>();
  const [fileError, setFileError] = useState<string>();
  const [fields, setFields] = useState<SessionFields>({ firstDay: '', lastDay: '', minDaysBetween: '' });
  const [nonExamDays, setNonExamDays] = useState('');
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const errors = validateSession(fields);
  const days = parseHolidays(nonExamDays);
  const daysError = days.invalid.length > 0 ? `Неразпозната дата: ${days.invalid.join(', ')}` : undefined;
  const valid = Object.keys(errors).length === 0 && !daysError;

  async function read(file: File) {
    setError(undefined);
    const { doc: read, error: problem } = parseSessionDocument(await file.text());
    setFileError(problem);
    setDoc(read);
    if (!read) return;
    setFields({
      firstDay: read.session.firstDay ?? '',
      lastDay: read.session.lastDay ?? '',
      minDaysBetween: read.session.minDaysBetween !== undefined ? String(read.session.minDaysBetween) : '3',
    });
    setNonExamDays((read.nonExamDays ?? []).join(', '));
    setTouched(false);
  }

  async function submit() {
    setTouched(true);
    if (!doc || !valid) return;
    setBusy(true);
    setError(undefined);
    try {
      const imported = unwrap(
        await api.POST('/api/exam-sessions', {
          params: { query: name.trim() ? { name: name.trim() } : {} },
          body: withSettings(doc, fields, days.dates),
        }),
      );
      setDoc(undefined);
      onImported(imported);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 400
          ? 'Сървърът не прие файла на сесията. Проверете полетата на изпитите и опитайте отново.'
          : describeError(e),
      );
    } finally {
      setBusy(false);
    }
  }

  const show = (field: keyof SessionFields) => (touched || fields[field] !== '' ? errors[field] : undefined);

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        Изберете файла на сесията (JSON с изпитите, настройките и желанията на преподавателите). Датите и
        дните между изпитите могат да се променят преди импорта.
      </Typography>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
        <Button variant="outlined" component="label" startIcon={<UploadFileIcon />}>
          Избор на файл на сесия
          <input
            hidden
            type="file"
            accept="application/json,.json"
            aria-label="Файл на сесия"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void read(file);
            }}
          />
        </Button>
        {doc && (
          <Typography>
            {KIND_LABEL[doc.session.kind]} сесия, {FORM_LABEL[doc.session.studyForm]}, {doc.exams.length} изпита
          </Typography>
        )}
      </Stack>
      {fileError && <Alert severity="error">{fileError}</Alert>}
      {doc && (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              size="small"
              type="date"
              label="Първи ден"
              value={fields.firstDay}
              onChange={(e) => setFields({ ...fields, firstDay: e.target.value })}
              error={!!show('firstDay')}
              helperText={show('firstDay')}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              size="small"
              type="date"
              label="Последен ден"
              value={fields.lastDay}
              onChange={(e) => setFields({ ...fields, lastDay: e.target.value })}
              error={!!show('lastDay')}
              helperText={show('lastDay')}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              size="small"
              label={`Най-малко дни между изпитите (${FORM_LABEL[doc.session.studyForm]})`}
              value={fields.minDaysBetween}
              onChange={(e) => setFields({ ...fields, minDaysBetween: e.target.value })}
              error={!!show('minDaysBetween')}
              helperText={show('minDaysBetween')}
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
              sx={{ minWidth: 320 }}
            />
          </Stack>
          <TextField
            size="small"
            label="Дни без изпити"
            placeholder="01.02.2027, 03.03.2027"
            value={nonExamDays}
            onChange={(e) => setNonExamDays(e.target.value)}
            error={!!daysError}
            helperText={daysError ?? 'Дати, разделени със запетая, например 01.02.2027.'}
          />
          <TextField size="small" label="Име (по желание)" value={name} onChange={(e) => setName(e.target.value)} />
          <div>
            <Button
              variant="contained"
              onClick={() => void submit()}
              disabled={busy}
              startIcon={busy ? <CircularProgress size={16} color="inherit" aria-label="Импортиране" /> : undefined}
            >
              Импортирай сесията
            </Button>
          </div>
        </>
      )}
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}
