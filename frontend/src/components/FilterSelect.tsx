import { MenuItem, TextField } from '@mui/material';
import { narrowedHint, WRAPPED_HINT } from '../lib/narrowedHint';

interface Props {
  label: string;
  /** The chosen value; undefined means "Всички". */
  value: string | number | undefined;
  /** The values `/filters` still offers; undefined while they load. */
  values: readonly (string | number)[] | undefined;
  /** How many values the whole timetable has; without it the select never says that values are hidden. */
  total?: number;
  /** Text shown for a code, such as "Редовно" for FULL_TIME; an unknown code is shown as it is. */
  names?: Record<string, string>;
  /** Width on wider screens, so a long label is not cut while the select is empty; 160 by default. */
  minWidth?: number;
  onChange: (value: string | undefined) => void;
}

/**
 * A select of one sheet filter with "Всички" to clear it. A chosen value that the newest
 * answer of `/filters` no longer offers stays shown as chosen, so the user sees why nothing is found.
 * With `total` and no value chosen, a helper text says when the other filters hide some of the values.
 */
export function FilterSelect({ label, value, values, total, names, minWidth = 160, onChange }: Props) {
  const offered = values ?? [];
  const missing = value !== undefined && !offered.includes(value);
  const name = (v: string | number) => names?.[String(v)] ?? v;
  return (
    <TextField
      select
      size="small"
      label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      helperText={narrowedHint(values?.length, total, value !== undefined)}
      sx={{ minWidth: { md: minWidth }, ...WRAPPED_HINT }}
    >
      <MenuItem value="">Всички</MenuItem>
      {offered.map((v) => (
        <MenuItem key={v} value={v}>
          {name(v)}
        </MenuItem>
      ))}
      {missing && <MenuItem value={value}>{name(value)}</MenuItem>}
    </TextField>
  );
}
