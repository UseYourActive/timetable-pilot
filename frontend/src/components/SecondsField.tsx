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
  /** A hint under the field; the error takes its place. A blank one keeps the line free for a hint that comes later (D9.2). */
  hint?: string;
}

/**
 * The time limit of a run: follows the value of the page until the user types, then keeps the text as typed
 * and gives the page a whole number in range or nothing (D7.3).
 */
export function SecondsField({ value, onChange, disabled, hint }: Props) {
  const [typedText, setTypedText] = useState<string>();
  const wrong = value === undefined;

  function change(typed: string) {
    setTypedText(typed);
    // An empty text is the number 0, which is out of range too.
    const seconds = Number(typed);
    onChange(Number.isInteger(seconds) && seconds >= MIN && seconds <= MAX ? seconds : undefined);
  }

  return (
    <TextField
      size="small"
      type="number"
      label="Време (секунди)"
      value={typedText ?? value ?? ''}
      disabled={disabled}
      onChange={(e) => change(e.target.value)}
      error={wrong}
      helperText={wrong ? `Въведете цяло число от ${MIN} до ${MAX}.` : hint}
      // The field is narrower than the hint: beside other fields the line runs on under the button.
      slotProps={{ formHelperText: { sx: hint === undefined ? undefined : { whiteSpace: { md: 'nowrap' } } } }}
      // Wide selects beside it give way instead, so its label is not cut off.
      sx={{ width: { md: 160 }, flexShrink: 0 }}
    />
  );
}
