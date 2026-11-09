import SwapRequest from '../../models/SwapRequest.js';
import Schedule from '../../models/Schedule.js';
import {
  BLOCKING_STEPS,
  NORMAL_WORKFLOW_STATUSES,
  ROLES,
  SWAP_REQUEST_STATUS,
} from '../../config/constants.js';

// REQ-035 to 039 (docs/schema.md, "Workflow status and blocking step for Sprint 2"): a normal student's status from
// their swap requests. An open request waits on "Swap request awaiting review". Otherwise the outcome of the latest
// request (completed, withdrawn, expired) is shown while it belongs to the term of the student's latest schedule;
// a request from an earlier term no longer applies, so the base schedule rule (priority 10) decides.
// A request the student completed for someone else (REQ-037, completedBy) counts too: both students swapped.
const OPEN_BLOCKING_STEP = BLOCKING_STEPS.find((step) => step === 'Swap request awaiting review');

const OUTCOME_STATUS = Object.freeze({
  [SWAP_REQUEST_STATUS.COMPLETED]: NORMAL_WORKFLOW_STATUSES.SWAP_COMPLETED,
  [SWAP_REQUEST_STATUS.WITHDRAWN]: NORMAL_WORKFLOW_STATUSES.SWAP_WITHDRAWN,
  [SWAP_REQUEST_STATUS.EXPIRED]: NORMAL_WORKFLOW_STATUSES.SWAP_EXPIRED,
});

export default {
  name: 'swap',
  priority: 50, // an open request outranks the base schedule rules (10)
  // Returns the status for a normal student with swap requests, or null when the rule does not apply.
  async evaluate({ student, role }) {
    if (role !== ROLES.NORMAL_STUDENT) return null;
    // Completed requests are never open, so an open one is always the student's own.
    const requests = await SwapRequest.find({
      $or: [{ student: student._id }, { completedBy: student._id }],
    })
      .select('status term updatedAt')
      .sort({ updatedAt: -1 })
      .lean();
    if (requests.length === 0) return null;

    if (requests.some((request) => request.status === SWAP_REQUEST_STATUS.OPEN)) {
      return {
        workflowStatus: NORMAL_WORKFLOW_STATUSES.SWAP_REQUEST_OPEN,
        blockingStep: OPEN_BLOCKING_STEP,
      };
    }

    // Newest first; on the same time a completed request comes first. Completing someone else's request closes the
    // student's own open request in the same moment, and the swap is what the status must show.
    const [latest] = [...requests].sort(
      (a, b) =>
        new Date(b.updatedAt) - new Date(a.updatedAt) ||
        Number(b.status === SWAP_REQUEST_STATUS.COMPLETED) -
          Number(a.status === SWAP_REQUEST_STATUS.COMPLETED),
    );
    const latestSchedule = await Schedule.findOne({ student: student._id })
      .sort({ createdAt: -1 })
      .select('term')
      .lean();
    if (!latestSchedule || String(latestSchedule.term) !== String(latest.term)) return null;
    const workflowStatus = OUTCOME_STATUS[latest.status];
    return workflowStatus ? { workflowStatus, blockingStep: null } : null;
  },
};
