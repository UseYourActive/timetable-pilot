import UploadFileIcon from '@mui/icons-material/UploadFile';
import { Alert, Box, Button, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { api, ApiError, unwrap, type Schemas } from '../api/client';
import { describeError } from '../lib/errors';
import {
  DEFAULT_GAP,
  FORM_LABEL,
  KIND_LABEL,
  parseSessionDocument,
  typedDate,
  validateSession,
  withSettings,
  type ExamSessionInput,
  type SessionFields,
} from '../lib/exams';
import { parseDates } from '../lib/format';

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const errors = validateSession(fields);
  const days = parseDates(nonExamDays);
  const daysError = days.invalid.length > 0 ? `Неразпозната дата: ${days.invalid.join(', ')}. Въведете я като ДД.ММ.ГГГГ, например 01.02.2027.` : undefined;
  const valid = Object.keys(errors).length === 0 && !daysError;

  async function read(file: File) {
    setError(undefined);
    let text: string;
    try {
      text = await file.text();
    } catch {
      setDoc(undefined);
      setFileError('Файлът не може да бъде прочетен. Проверете дали още е на същото място и го изберете отново.');
      return;
    }
    const { doc: read, error: problem } = parseSessionDocument(text);
    setFileError(problem);
    setDoc(read);
    if (!read) return;
    setFields({
      firstDay: typedDate(read.session.firstDay),
      lastDay: typedDate(read.session.lastDay),
      // no gap in the file: the field stays empty and the server's default applies
      minDaysBetween: read.session.minDaysBetween != null ? String(read.session.minDaysBetween) : '',
    });
    setNonExamDays((read.nonExamDays ?? []).map(typedDate).join(', '));
  }

  async function submit() {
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

  const defaultGap = doc ? DEFAULT_GAP[doc.session.kind] : 0;
  const gapHint = doc
    ? `Празно поле: важи настройката на сървъра, по подразбиране ${defaultGap} ${defaultGap === 1 ? 'ден' : 'дни'} за ${KIND_LABEL[doc.session.kind]} сесия.`
    : undefined;

  return (
    <Stack
      component="form"
      noValidate
      spacing={2}
      sx={{ maxWidth: 640 }}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Typography variant="body2" color="text.secondary">
        Изберете файла на сесията (JSON с изпитите, настройките и желанията на преподавателите). Датите и
        дните между изпитите могат да се променят преди импорта.
      </Typography>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
        <Button variant="outlined" component="label" startIcon={<UploadFileIcon />}>
          Избери файл на сесия
          <input
            hidden
            type="file"
            accept="application/json,.json"
            aria-label="Файл на сесия"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void read(file);
              // a corrected file with the same name must start a new change event
              e.target.value = '';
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
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
            <TextField
              size="small"
              label="Първи ден"
              value={fields.firstDay}
              onChange={(e) => setFields({ ...fields, firstDay: e.target.value })}
              error={!!errors.firstDay}
              helperText={errors.firstDay ?? 'ДД.ММ.ГГГГ'}
              fullWidth
            />
            <TextField
              size="small"
              label="Последен ден"
              value={fields.lastDay}
              onChange={(e) => setFields({ ...fields, lastDay: e.target.value })}
              error={!!errors.lastDay}
              helperText={errors.lastDay ?? 'ДД.ММ.ГГГГ'}
              fullWidth
            />
          </Stack>
          <TextField
            size="small"
            label={`Най-малко дни между изпитите (${FORM_LABEL[doc.session.studyForm]})`}
            value={fields.minDaysBetween}
            onChange={(e) => setFields({ ...fields, minDaysBetween: e.target.value })}
            error={!!errors.minDaysBetween}
            helperText={errors.minDaysBetween ?? gapHint}
            slotProps={{ htmlInput: { inputMode: 'numeric' } }}
          />
          <TextField
            size="small"
            label="Дни без изпити"
            value={nonExamDays}
            onChange={(e) => setNonExamDays(e.target.value)}
            error={!!daysError}
            helperText={daysError ?? 'Дати, разделени със запетая, например 01.02.2027.'}
          />
          <TextField size="small" label="Име (по желание)" value={name} onChange={(e) => setName(e.target.value)} />
          <Box>
            <Button
              type="submit"
              variant="contained"
              disabled={busy || !valid}
              startIcon={busy ? <CircularProgress size={16} color="inherit" aria-label="Импортиране" /> : undefined}
            >
              Импортирай сесията
            </Button>
          </Box>
        </>
      )}
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}
