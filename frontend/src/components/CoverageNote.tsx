import { Alert } from '@mui/material';

/**
 * Up to so many departments the data counts as a part of the university. The server knows only the departments in
 * the data, and an export of the whole university would name dozens (open question D4).
 */
const MAX_DEPARTMENTS = 5;

/** The names in Bulgarian quotes, joined as „А“, „Б“ и „В“. */
function quoted(names: readonly string[]): string {
  const all = names.map((name) => `„${name}“`);
  return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} и ${all[all.length - 1]}`;
}

interface Props {
  /** The departments of the whole timetable, not narrowed by filters; undefined while they are not known. */
  departments: readonly string[] | undefined;
}

/** Says which departments the imported data covers, so a sheet with one teacher is not taken for a fault (F11). */
export function CoverageNote({ departments = [] }: Props) {
  if (departments.length === 0 || departments.length > MAX_DEPARTMENTS) return null;
  return (
    // design D9.2 exception: the note comes with the first values of the filters below it and moves them down once.
    <Alert severity="info" role="note" aria-label="Обхват на данните" sx={{ mb: 2 }}>
      Данните съдържат само занятията на преподавателите от {departments.length === 1 ? 'катедра' : 'катедрите'}{' '}
      {quoted(departments)}. Занятия на други катедри не са внесени и не се показват.
    </Alert>
  );
}
