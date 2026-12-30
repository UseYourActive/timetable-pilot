import { Typography } from '@mui/material';

/**
 * The second line of a class in a list: its details, and above them the text of a class that is not held (F2, #888)
 * and of one that moved (#895). The words carry the meaning, the colour only supports them (D2.2).
 */
export function ClassDetails({ cancelled, earlier, details }: { cancelled?: string; earlier?: string; details: string }) {
  if (cancelled === undefined && earlier === undefined) return details;
  return (
    <>
      {cancelled !== undefined && <Mark color="error" text={cancelled} />}
      {earlier !== undefined && <Mark color="warning" text={earlier} />}
      {details}
    </>
  );
}

function Mark({ color, text }: { color: 'error' | 'warning'; text: string }) {
  return (
    <Typography component="span" variant="body2" color={color} sx={{ display: 'block', fontWeight: 700, overflowWrap: 'anywhere' }}>
      {/* The space keeps the words of two lines apart where the text is read as one. */}
      {`${text} `}
    </Typography>
  );
}
