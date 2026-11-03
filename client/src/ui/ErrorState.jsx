import { Button } from '@mui/material';
import ErrorOutlinedIcon from '@mui/icons-material/ErrorOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import EmptyState from './EmptyState';

// Shown when loading data failed. Always pass onRetry so the user can recover without reloading the page.
export default function ErrorState({ title = 'Something went wrong', message, onRetry }) {
  return (
    <EmptyState
      icon={ErrorOutlinedIcon}
      title={title}
      description={message || 'We could not load this. Check your connection and try again.'}
      action={
        onRetry && (
          <Button variant="outlined" startIcon={<RefreshIcon />} onClick={onRetry}>
            Try again
          </Button>
        )
      }
    />
  );
}
