import { TextField } from '@mui/material';
import { useState } from 'react';

/** The limits of `timeLimitSeconds` in the contract. */
const MIN = 1;
const MAX = 3600;

interface Props {
  /** The time limit; undefined while the typed text is not a valid one. */
  value: number | undefined;
  onChange: (seconds: number | undefined) => void;
  disabled?: boolean;
}

/** The time limit of a run: keeps the text as typed and gives the page a whole number in range or nothing (D7.3). */
export function SecondsField({ value, onChange, disabled }: Props) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const wrong = value === undefined;

  function change(typed: string) {
    setText(typed);
    // An empty text is the number 0, which is out of range too.
    const seconds = Number(typed);
    onChange(Number.isInteger(seconds) && seconds >= MIN && seconds <= MAX ? seconds : undefined);
  }

  return (
    <TextField
      size="small"
      type="number"
      label="Време (секунди)"
      value={text}
      disabled={disabled}
      onChange={(e) => change(e.target.value)}
      error={wrong}
      helperText={wrong ? `Въведете цяло число от ${MIN} до ${MAX}.` : undefined}
      sx={{ width: { md: 160 } }}
    />
  );
}
