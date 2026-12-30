import { Box, type SxProps } from '@mui/material';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A named section that scrolls sideways. It takes the keyboard focus only while its content is wider than itself,
 * so the arrow keys can scroll it (WCAG 2.1.1) and a grid that fits adds no Tab stop (D10.3, #935). The state lives
 * here and not in the sheet, so a change of width does not draw the cells again (Q005).
 */
export function ScrollArea({ label, sx, children }: { label: string; sx: SxProps; children: ReactNode }) {
  const area = useRef<HTMLElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const element = area.current;
    // jsdom has no ResizeObserver; every browser calls it once at the start and then after each change of size.
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setScrolls(element.scrollWidth > element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <Box component="section" ref={area} aria-label={label} tabIndex={scrolls ? 0 : undefined} sx={sx}>
      {children}
    </Box>
  );
}
