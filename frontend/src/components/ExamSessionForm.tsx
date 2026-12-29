import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { Alert, Box, Button, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { useMemo, useRef, useState } from 'react';
import { api, ApiError, unwrap, type Schemas } from '../api/client';
import { describeDetail, describeError, isBulgarian } from '../lib/errors';
import {
  DEFAULT_GAP,
  FORM_LABEL,
  invalidExams,
  KIND_LABEL,
  noExamDay,
  parseSessionDocument,
  sessionFromChoice,
  typedDate,
  validateSession,
  withSettings,
  type ExamSessionInput,
  type ProposalChoice,
  type SessionFields,
} from '../lib/exams';
import { parseDates, withReadableDates } from '../lib/format';
import { ExamProposalPicker } from './ExamProposalPicker';

interface Props {
  onImported: (session: Schemas['ExamSessionSummary']) => void;
}

const NO_FIELDS: SessionFields = { firstDay: '', lastDay: '', minDaysBetween: '' };

/** The longest name the server accepts (openapi.yaml, importExamSession). */
const MAX_NAME = 200;

/**
 * Some reasons of the server are Bulgarian sentences for the reader, such as a period that is too long;
 * others are texts of exceptions in English, and those get a sentence of the client (design D8.2).
 */
function describeRefusal(e: unknown): string {
  return e instanceof ApiError && e.status === 400 && isBulgarian(e.message)
    ? withReadableDates(describeDetail(e))
    : describeError(e, {
        400: 'Сървърът не прие данните на сесията. Проверете датите, изпитващите и броя на студентите и опитайте отново.',
      });
}

/**
 * A new exam session, from one of two sources: the session file (exams, settings and teacher wishes),
 * or the exams that staff tick in the list from the imported perfokartas. For both they give the dates,
 * the smallest number of days between two exams of a group and the days without exams. Each wrong
 * value is explained at its field.
 */
export function ExamSessionForm({ onImported }: Props) {
  const [fileDoc, setFileDoc] = useState<ExamSessionInput>();
  /** The list from the imported data is open; then no file counts. */
  const [composing, setComposing] = useState(false);
  const [choice, setChoice] = useState<ProposalChoice>();
  /** Counts the choices of a source, so a file that is read late does not come back. */
  const source = useRef(0);
  const [fileError, setFileError] = useState<string>();
  const [fields, setFields] = useState(NO_FIELDS);
  const [nonExamDays, setNonExamDays] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const doc = useMemo(
    () => (composing ? choice && sessionFromChoice(choice) : fileDoc),
    [composing, choice, fileDoc],
  );
  const rowsValid = useMemo(() => !composing || !choice || invalidExams(choice).length === 0, [composing, choice]);
  const days = parseDates(nonExamDays);
  const empty = noExamDay(fields, days.dates, doc?.session.weekdays);
  const errors = { ...(empty?.lastDay && { lastDay: empty.lastDay }), ...validateSession(fields) };
  const daysError =
    days.invalid.length > 0
      ? `Неразпозната дата: ${days.invalid.join(', ')}. Въведете я като ДД.ММ.ГГГГ, например 01.02.2027.`
      : empty?.nonExamDays;
  const valid = Object.keys(errors).length === 0 && !daysError && rowsValid;

  function compose() {
    if (composing) return; // a second click must not throw the ticks away
    source.current += 1;
    setFileDoc(undefined);
    setFileError(undefined);
    setError(undefined);
    setFields(NO_FIELDS);
    setNonExamDays('');
    setName('');
    setComposing(true);
  }

  function closeList() {
    setComposing(false);
    setChoice(undefined);
  }

  async function read(file: File) {
    source.current += 1;
    const mine = source.current;
    closeList();
    setError(undefined);
    let text: string;
    try {
      text = await file.text();
    } catch {
      if (mine !== source.current) return;
      setFileDoc(undefined);
      setFileError('Файлът не може да бъде прочетен. Проверете дали още е на същото място и го изберете отново.');
      return;
    }
    if (mine !== source.current) return;
    const { doc: read, error: problem } = parseSessionDocument(text);
    setFileError(problem);
    setFileDoc(read);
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
    if (!doc || !valid || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const imported = unwrap(
        await api.POST('/api/exam-sessions', {
          params: { query: name.trim() ? { name: name.trim() } : {} },
          body: withSettings(doc, fields, days.dates),
        }),
      );
      setFileDoc(undefined);
      closeList();
      onImported(imported);
    } catch (e) {
      setError(
        composing
          ? `Сесията не беше създадена. ${describeRefusal(e)}`
          : describeError(e, {
              400: 'Сървърът не прие файла на сесията. Проверете полетата на изпитите и опитайте отново.',
            }),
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
    <Stack spacing={2}>
      {/* Narrower than the form: at 640 px a line of this small text has more than 80 characters (Q009). */}
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 560 }}>
        Изберете файла на сесията (JSON с изпитите, настройките и желанията на преподавателите) или съставете
        редовна сесия за редовно обучение от импортираните перфокарти. Датите и дните между изпитите се
        попълват преди създаването на сесията.
      </Typography>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
        <Button variant="outlined" component="label" disabled={busy} startIcon={<UploadFileIcon />}>
          Избери файл на сесия
          <input
            hidden
            type="file"
            disabled={busy}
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
        <Button
          variant="outlined"
          disabled={busy}
          startIcon={<PlaylistAddCheckIcon />}
          aria-expanded={composing}
          onClick={compose}
        >
          Състави от импортирани данни
        </Button>
        {doc && (
          <Typography>
            {KIND_LABEL[doc.session.kind]} сесия, {FORM_LABEL[doc.session.studyForm]}, {doc.exams.length} изпита
          </Typography>
        )}
      </Stack>
      {fileError && <Alert severity="error">{fileError}</Alert>}
      {composing && <ExamProposalPicker choice={choice} onChoice={setChoice} />}
      {doc && (
        // Without the list above: Enter in one of its fields must not send the session.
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
          <TextField
            size="small"
            label="Име (по желание)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            slotProps={{ htmlInput: { maxLength: MAX_NAME } }}
          />
          <Box>
            <Button
              type="submit"
              variant="contained"
              disabled={busy || !valid}
              startIcon={busy ? <CircularProgress size={16} color="inherit" aria-label={composing ? 'Създаване' : 'Импортиране'} /> : undefined}
            >
              {composing ? 'Създай сесията' : 'Импортирай сесията'}
            </Button>
          </Box>
        </Stack>
      )}
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}
