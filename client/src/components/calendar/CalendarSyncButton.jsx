import { Button, Tooltip } from '@mui/material';
import GoogleIcon from '@mui/icons-material/Google';

// REQ-116: opens the Google Calendar dialog. Like the PDF buttons, it works only once the schedule is processed.
export default function CalendarSyncButton({ isFinal, onClick }) {
  const hint = isFinal ? '' : 'Available once your schedule is processed';
  return (
    <Tooltip title={hint}>
      <span>
        <Button variant="outlined" startIcon={<GoogleIcon />} onClick={onClick} disabled={!isFinal}>
          Sync to Google Calendar
        </Button>
      </span>
    </Tooltip>
  );
}
