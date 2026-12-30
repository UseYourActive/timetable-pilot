import { MenuItem, TextField } from '@mui/material';

/** The value of the first entry: the run starts from nothing. */
const EMPTY = 'empty';

/** A long name wraps instead of being cut off, as in the select „Разпис“ (D10.1). */
const WRAPPED = { whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;

/** With nothing to offer the field stays disabled, so its texts keep a contrast of 4.5:1 (WCAG 1.4.3, #897). */
const READABLE_DISABLED = {
  '& .MuiInputLabel-root.Mui-disabled': { color: 'text.secondary' },
  '&& .MuiSelect-select.Mui-disabled': { color: 'text.secondary', WebkitTextFillColor: 'currentcolor' },
} as const;

interface Props {
  /** The first entry, such as „Празен разпис“. */
  emptyLabel: string;
  options: { id: string; label: string }[];
  /** The id of the chosen option; undefined starts from nothing. */
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  /** While the page loads; without an option the field is disabled by itself. */
  disabled?: boolean;
  size?: 'small' | 'medium';
}

/** „Започни от“: the older result from which a new run starts (F2). */
export function StartFromField({ emptyLabel, options, value, onChange, disabled = false, size }: Props) {
  return (
    <TextField
      select
      size={size}
      label="Започни от"
      value={value ?? EMPTY}
      disabled={disabled || options.length === 0}
      onChange={(e) => onChange(e.target.value === EMPTY ? undefined : e.target.value)}
      sx={{ width: { md: 440 }, maxWidth: '100%', '&& .MuiSelect-select': WRAPPED, ...READABLE_DISABLED }}
    >
      <MenuItem value={EMPTY}>{emptyLabel}</MenuItem>
      {options.map((o) => (
        <MenuItem key={o.id} value={o.id} sx={WRAPPED}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  );
}
