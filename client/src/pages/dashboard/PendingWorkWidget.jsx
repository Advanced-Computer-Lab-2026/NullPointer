import { Link as RouterLink } from 'react-router-dom';
import { Button } from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { ErrorState, LoadingState, SectionCard } from '../../ui';
import PendingWorkStats from './PendingWorkStats';
import usePendingWorkSummary from './usePendingWorkSummary';
import PendingActionsOutlinedIcon from '@mui/icons-material/PendingActionsOutlined';

// REQ-122 home widget (Coordinator): the three numbers that need attention, and a link to the full dashboard.
export default function PendingWorkWidget() {
  const { data, loading, error, reload } = usePendingWorkSummary();
  return (
    <SectionCard icon={PendingActionsOutlinedIcon}
      title="Pending work"
      description="Students blocked in their workflow and requests waiting for someone."
      actions={
        <Button component={RouterLink} to="/pending-work" endIcon={<ArrowForwardIcon />}>
          View pending work
        </Button>
      }
    >
      {loading && <LoadingState variant="cards" rows={3} />}
      {!loading && error && <ErrorState message={error} onRetry={reload} />}
      {!loading && !error && <PendingWorkStats totals={data?.totals} keys={['blocked', 'awaitingAction', 'completedSwaps']} />}
    </SectionCard>
  );
}
