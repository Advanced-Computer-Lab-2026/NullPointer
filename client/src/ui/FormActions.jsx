import { Box, Button, Stack } from '@mui/material';

// Save and Cancel, always in the same place and order (Cancel on the left, the main action on the right).
// startAction (optional) sits alone at the far left, e.g. a Delete button in a details dialog.
export default function FormActions({
  onCancel,
  submitLabel = 'Save',
  cancelLabel = 'Cancel',
  loading = false,
  disabled = false,
  submitType = 'submit',
  onSubmit,
  justify = 'flex-end',
  startAction,
}) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ justifyContent: justify, pt: 2 }}>
      {startAction && <Box sx={{ mr: 'auto' }}>{startAction}</Box>}
      {onCancel && (
        <Button onClick={onCancel} disabled={loading}>
          {cancelLabel}
        </Button>
      )}
      <Button
        type={submitType}
        variant="contained"
        loading={loading}
        disabled={disabled}
        onClick={submitType === 'button' ? onSubmit : undefined}
      >
        {submitLabel}
      </Button>
    </Stack>
  );
}
