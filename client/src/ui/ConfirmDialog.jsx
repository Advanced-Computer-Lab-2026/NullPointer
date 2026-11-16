import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';

// Required for every destructive or hard-to-undo action (delete, reject, withdraw, reverse). Never window.confirm().
// Say what will happen in `description`. tone="error" makes the confirm button red.
// hideConfirm leaves only the cancel button, for when the action turns out to be impossible (say why in `description`).
export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  loading = false,
  onConfirm,
  onClose,
  hideConfirm = false,
}) {
  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <DialogContentText>{description}</DialogContentText>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={loading}>
          {cancelLabel}
        </Button>
        {!hideConfirm && (
          <Button variant="contained" color={tone} onClick={onConfirm} loading={loading} autoFocus>
            {confirmLabel}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
