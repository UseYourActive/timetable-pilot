import { Typography } from '@mui/material';

/**
 * The second line of a class in a list: its details, and above them the text of a class that is not held
 * (F2, #888). The words carry the meaning, the colour only supports them (D2.2).
 */
export function ClassDetails({ cancelled, details }: { cancelled?: string; details: string }) {
  if (cancelled === undefined) return details;
  return (
    <>
      <Typography component="span" variant="body2" color="error" sx={{ display: 'block', fontWeight: 700 }}>
        {/* The space keeps the words of two lines apart where the text is read as one. */}
        {`${cancelled} `}
      </Typography>
      {details}
    </>
  );
}
