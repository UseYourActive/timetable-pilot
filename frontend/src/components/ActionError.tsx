import { Alert } from '@mui/material';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The error of an action in a long list or dialog. It stands at the end, so it comes into view by itself:
 * the part on the screen may be a whole screen above it (design D8.1).
 */
export function ActionError({ children, action }: { children: ReactNode; action?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Braces: newer browsers return a promise from scrollIntoView, which React would take for a cleanup function.
  useEffect(() => {
    void ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <Alert ref={ref} severity="error" action={action} sx={{ mt: 2 }}>
      {children}
    </Alert>
  );
}
