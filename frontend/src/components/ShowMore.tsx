import { Box, Button } from '@mui/material';
import { useState, type ReactNode } from 'react';

/** Rows of a table shown at once; the rest come with "Покажи още" (design D5.3). */
export const ROWS = 50;

/**
 * How many of `total` rows to render, and the button for the next ones (nothing when all are shown).
 * The count starts again when `resetKey` changes, for example a filter.
 */
export function useShowMore(total: number, resetKey?: string): { visible: number; more: ReactNode } {
  const [visible, setVisible] = useState(ROWS);
  const [shownKey, setShownKey] = useState(resetKey);
  // Not in an effect: that also ran after the first drawing and took back a click that came before it (#331).
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    setVisible(ROWS);
  }
  const more =
    total > visible ? (
      <Box sx={{ display: 'flex', justifyContent: 'center', mt: 2 }}>
        <Button variant="outlined" onClick={() => setVisible((v) => v + ROWS)}>
          Покажи още ({total - visible} оставащи)
        </Button>
      </Box>
    ) : null;
  return { visible, more };
}
