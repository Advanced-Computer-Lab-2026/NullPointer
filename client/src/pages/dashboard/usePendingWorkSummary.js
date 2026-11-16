import { getPendingWorkSummary } from '../../api/dashboard';
import useLoad from './useLoad';

// Loads the pending-work summary (REQ-122) with its own loading and error, and a reload for the retry button.
export default function usePendingWorkSummary() {
  return useLoad(getPendingWorkSummary, 'pending-work-summary');
}
