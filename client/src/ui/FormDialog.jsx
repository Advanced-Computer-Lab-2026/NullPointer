import { Dialog, DialogContent, DialogTitle, Stack } from '@mui/material';
import FormActions from './FormActions';
import InlineAlert from './InlineAlert';

// A dialog around a form. Put the fields in children. onSubmit gets the submit event; `error` shows a message at the top.
export default function FormDialog({
  open,
  title,
  onClose,
  onSubmit,
  submitLabel = 'Save',
  loading = false,
  error,
  maxWidth = 'sm',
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
          <FormActions onCancel={onClose} submitLabel={submitLabel} loading={loading} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
