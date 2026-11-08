import { Alert, AlertTitle } from '@mui/material';

// A message that stays in the page (for example "this schedule is read-only"). severity: error | warning | info | success.
export default function InlineAlert({ severity = 'info', title, children, action, onClose, sx }) {
  return (
    <Alert
      severity={severity}
      action={action}
      onClose={onClose}
      sx={{ alignItems: 'center', ...sx }}
    >
      {title && <AlertTitle sx={{ mb: children ? 0.5 : 0 }}>{title}</AlertTitle>}
      {children}
    </Alert>
  );
}
