import { Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';

/** Asks before unsaved changes are left: save them, give them up, or stay (also with Esc). */
export function UnsavedDialog({
  open,
  text,
  saving,
  onSave,
  onDiscard,
  onStay,
}: {
  open: boolean;
  text: string;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onStay: () => void;
}) {
  return (
    <Dialog open={open} onClose={() => !saving && onStay()} aria-describedby="unsaved-text">
      <DialogTitle>Има незаписани промени</DialogTitle>
      <DialogContent>
        <DialogContentText id="unsaved-text">{text}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onStay} disabled={saving}>
          Остани
        </Button>
        <Button color="error" onClick={onDiscard} disabled={saving}>
          Откажи промените
        </Button>
        <Button
          variant="contained"
          onClick={onSave}
          disabled={saving}
          startIcon={saving ? <CircularProgress size={16} color="inherit" aria-label="Записване" /> : undefined}
        >
          Запиши
        </Button>
      </DialogActions>
    </Dialog>
  );
}
