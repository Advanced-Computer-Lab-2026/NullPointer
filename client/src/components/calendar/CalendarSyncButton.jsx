import { Button, Tooltip } from '@mui/material';
import GoogleIcon from '@mui/icons-material/Google';

// REQ-116: opens the Google Calendar dialog. Like the PDF buttons, it works only once the schedule is processed (on My
// exams: once the exam timetable is published, `hint` says so).
export default function CalendarSyncButton({ isFinal, onClick, hint: waitingHint = 'Available once your schedule is processed' }) {
  const hint = isFinal ? '' : waitingHint;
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
