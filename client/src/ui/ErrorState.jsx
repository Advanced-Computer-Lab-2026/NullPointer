import { Button } from '@mui/material';
import ErrorOutlinedIcon from '@mui/icons-material/ErrorOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import EmptyState from './EmptyState';
import PageContainer from './PageContainer';
import { useInPage } from './pageContext';

// Shown when loading data failed. Always pass onRetry so the user can recover without reloading the page.
// Returned by a page on its own (outside a PageContainer), it puts itself in one, so it has the page's width.
export default function ErrorState({ title = 'Something went wrong', message, onRetry }) {
  const inPage = useInPage();
  const state = (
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
  return inPage ? state : <PageContainer>{state}</PageContainer>;
}
