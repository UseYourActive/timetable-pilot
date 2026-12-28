import { LinearProgress } from '@mui/material';

/**
 * The loading bar of a card (design D9.2). It lies over the top edge, so nothing below moves while it
 * shows; the card needs `position: 'relative'`.
 */
export function CardProgress({ label }: { label: string }) {
  return (
    <LinearProgress
      aria-label={label}
      sx={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        borderTopLeftRadius: 'inherit',
        borderTopRightRadius: 'inherit',
      }}
    />
  );
}
