import {
  Alert,
  Checkbox,
  FormControlLabel,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { memo, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import {
  coursesOf,
  editedText,
  examName,
  filterProposal,
  groupLabel,
  invalidExams,
  proposalOptions,
  specialtiesOf,
  validateExam,
  withEdit,
  withTicks,
  type ExamEdit,
  type ProposalChoice,
  type ProposalFilter,
  type ProposedExam,
} from '../lib/exams';
import { FilterSelect } from './FilterSelect';
import { useShowMore } from './ShowMore';

export type SetChoice = Dispatch<SetStateAction<ProposalChoice | undefined>>;

interface RowProps {
  exam: ProposedExam;
  ticked: boolean;
  edit: ExamEdit | undefined;
  onChoice: SetChoice;
}

/** Drawn again only when its own exam changes, not on every key pressed in another field (Q005). */
const ProposalRow = memo(function ProposalRow({ exam, ticked, edit, onChoice }: RowProps) {
  const name = examName(exam);
  const text = editedText(exam, edit);
  // An exam that is not ticked is not sent, so nothing in it can be wrong.
  const errors = ticked ? validateExam(exam, edit) : {};
  const change = (typed: ExamEdit) => onChoice((c) => c && withEdit(c, exam.id, typed));
  return (
    <TableRow selected={ticked} sx={{ '& > td': { verticalAlign: 'top' } }}>
      <TableCell padding="checkbox">
        <Checkbox
          checked={ticked}
          onChange={(_, on) => onChoice((c) => c && withTicks(c, [exam.id], on))}
          slotProps={{ input: { 'aria-label': `Избери ${name}` } }}
        />
      </TableCell>
      <TableCell>{specialtiesOf(exam).join(', ')}</TableCell>
      <TableCell align="right">{coursesOf(exam).join(', ')}</TableCell>
      <TableCell>{groupLabel(exam)}</TableCell>
      <TableCell>{exam.discipline}</TableCell>
      {/* design D7.1 exception: the head of the column is the visible label of the fields; a label in each of
          50 rows would only repeat it. */}
      <TableCell>
        <TextField
          size="small"
          value={text.examiners}
          onChange={(e) => change({ examiners: e.target.value })}
          error={!!errors.examiners}
          helperText={errors.examiners}
          sx={{ width: { xs: 240, md: 320 } }}
          slotProps={{ htmlInput: { 'aria-label': `Изпитващи: ${name}` } }}
        />
      </TableCell>
      <TableCell align="right">
        <TextField
          size="small"
          value={text.students}
          onChange={(e) => change({ students: e.target.value })}
          error={!!errors.students}
          helperText={errors.students}
          sx={{ width: 120, '& input': { textAlign: 'right' } }}
          slotProps={{ htmlInput: { 'aria-label': `Студенти: ${name}`, inputMode: 'numeric' } }}
        />
      </TableCell>
    </TableRow>
  );
});

interface Props {
  choice: ProposalChoice;
  onChoice: SetChoice;
}

/**
 * The exams the server proposes from the perfokartas, one row each: staff tick those that are held and
 * correct examiners and students. A filter only hides rows; ticks and edits stay in `choice`.
 */
export const ExamProposalTable = memo(function ExamProposalTable({ choice, onChoice }: Props) {
  const { proposal, ticked, edits } = choice;
  const [filter, setFilter] = useState<ProposalFilter>({});
  const options = useMemo(() => proposalOptions(proposal.exams), [proposal]);
  const matching = useMemo(() => filterProposal(proposal.exams, filter), [proposal, filter]);
  const { visible, more } = useShowMore(matching.length, `${filter.specialty ?? ''}/${filter.course ?? ''}`);
  const rows = matching.slice(0, visible);
  const tickedMatching = matching.filter((e) => ticked.has(e.id)).length;
  const allTicked = matching.length > 0 && tickedMatching === matching.length;
  // The field of a hidden row cannot explain itself, so a sentence names the row.
  const hiddenInvalid = invalidExams(choice).filter((e) => !rows.includes(e));

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        Перфокартата не посочва формата на оценяване. Списъкът съдържа само дисциплини с лекция в импортираните
        перфокарти и затова може да не е пълната сесия. Отбележете дисциплините, които имат изпит.
      </Alert>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <FilterSelect
          label="Специалност"
          value={filter.specialty}
          values={options.specialties}
          minWidth={320}
          onChange={(specialty) => setFilter((f) => ({ ...f, specialty }))}
        />
        <FilterSelect
          label="Курс"
          value={filter.course}
          values={options.courses}
          onChange={(course) => setFilter((f) => ({ ...f, course: course === undefined ? undefined : Number(course) }))}
        />
      </Stack>
      <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <FormControlLabel
          control={
            <Checkbox
              checked={allTicked}
              indeterminate={tickedMatching > 0 && !allTicked}
              disabled={matching.length === 0}
              onChange={() =>
                onChoice((c) => c && withTicks(c, matching.map((e) => e.id), !allTicked))
              }
            />
          }
          label="Избери всички показани"
        />
        <Typography variant="body2" role="status">
          Избрани: {ticked.size} от {proposal.exams.length}
        </Typography>
      </Stack>
      {matching.length === 0 ? (
        <Alert severity="info">Няма изпити за тази специалност и този курс. Променете филтрите.</Alert>
      ) : (
        <div>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox">Изпит</TableCell>
                  <TableCell>Специалност</TableCell>
                  <TableCell align="right">Курс</TableCell>
                  <TableCell>Група (език)</TableCell>
                  <TableCell>Дисциплина</TableCell>
                  <TableCell>Изпитващи (със запетая)</TableCell>
                  <TableCell align="right">Студенти</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((e) => (
                  <ProposalRow key={e.id} exam={e} ticked={ticked.has(e.id)} edit={edits[e.id]} onChoice={onChoice} />
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          {more}
        </div>
      )}
      {hiddenInvalid.length > 0 && (
        <Alert severity="error">
          Избрани изпити, които сега не се виждат, са без изпитващ или с грешен брой студенти:{' '}
          {hiddenInvalid.map(examName).join('; ')}. Променете филтрите или натиснете „Покажи още“ и ги поправете.
        </Alert>
      )}
    </Stack>
  );
});
