import { Alert } from '@mui/material';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The error of an action in a long list. It stands under the list, so it comes into view by itself:
 * the button of the row may be a whole screen above it (design D8.1).
 */
export function ActionError({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Braces: newer browsers return a promise from scrollIntoView, which React would take for a cleanup function.
  useEffect(() => {
    void ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <Alert ref={ref} severity="error" sx={{ mt: 2 }}>
      {children}
    </Alert>
  );
}
