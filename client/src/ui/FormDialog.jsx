import { Dialog, DialogContent, DialogTitle, Stack } from '@mui/material';
import FormActions from './FormActions';
import InlineAlert from './InlineAlert';

// A dialog around a form. Put the fields in children. onSubmit gets the submit event; `error` shows a message at the top.
// cancelLabel renames Cancel (e.g. "Close" for a read-only view); startAction puts one extra button at the far left.
export default function FormDialog({
  open,
  title,
  onClose,
  onSubmit,
  submitLabel = 'Save',
  loading = false,
  error,
  maxWidth = 'sm',
  cancelLabel = 'Cancel',
  startAction,
  children,
}) {
  const handleSubmit = (event) => {
    event.preventDefault();
    onSubmit?.(event);
  };
  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} maxWidth={maxWidth} fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <InlineAlert severity="error">{error}</InlineAlert>}
            {children}
          </Stack>
          <FormActions
            onCancel={onClose}
            submitLabel={submitLabel}
            cancelLabel={cancelLabel}
            loading={loading}
            startAction={startAction}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
