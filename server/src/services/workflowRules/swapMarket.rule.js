import SwapEntry from '../../models/SwapEntry.js';
import SwapRequest from '../../models/SwapRequest.js';
import Schedule from '../../models/Schedule.js';
import {
  BLOCKING_STEPS,
  NORMAL_WORKFLOW_STATUSES,
  ROLES,
  SWAP_ENTRY_ACTIVE_STATUSES,
  SWAP_ENTRY_STATUS,
  SWAP_REQUEST_STATUS,
} from '../../config/constants.js';

// Sprint 3, Smart Swap Marketplace: a normal student's status from their marketplace entries. An active entry
// (searching or on hold in a match) counts as an open swap request. Otherwise the outcome of the latest entry is shown
// while it belongs to the term of the student's latest schedule and is newer than their latest manual swap request
// (REQ-035 to 039); in every other case this rule steps aside and swap.rule.js decides.
const OPEN_BLOCKING_STEP = BLOCKING_STEPS.find((step) => step === 'Swap request awaiting review');

const OUTCOME_STATUS = Object.freeze({
  [SWAP_ENTRY_STATUS.COMPLETED]: NORMAL_WORKFLOW_STATUSES.SWAP_COMPLETED,
  [SWAP_ENTRY_STATUS.WITHDRAWN]: NORMAL_WORKFLOW_STATUSES.SWAP_WITHDRAWN,
  [SWAP_ENTRY_STATUS.EXPIRED]: NORMAL_WORKFLOW_STATUSES.SWAP_EXPIRED,
});

export default {
  name: 'swapMarket',
  priority: 55, // checked just before the manual swap rule (50)
  // Returns the status for a normal student with marketplace entries, or null when the rule does not apply.
  async evaluate({ student, role }) {
    if (role !== ROLES.NORMAL_STUDENT) return null;
    const entry = await SwapEntry.findOne({ student: student._id })
      .sort({ updatedAt: -1 })
      .select('status term updatedAt')
      .lean();
    if (!entry) return null;
    if (SWAP_ENTRY_ACTIVE_STATUSES.includes(entry.status)) {
      return {
        workflowStatus: NORMAL_WORKFLOW_STATUSES.SWAP_REQUEST_OPEN,
        blockingStep: OPEN_BLOCKING_STEP,
      };
    }

    const request = await SwapRequest.findOne({
      $or: [{ student: student._id }, { completedBy: student._id }],
    })
      .sort({ updatedAt: -1 })
      .select('status updatedAt')
      .lean();
    if (request?.status === SWAP_REQUEST_STATUS.OPEN) return null;
    if (request && new Date(request.updatedAt) > new Date(entry.updatedAt)) return null;

    const latestSchedule = await Schedule.findOne({ student: student._id })
      .sort({ createdAt: -1 })
      .select('term')
      .lean();
    if (!latestSchedule || String(latestSchedule.term) !== String(entry.term)) return null;
    const workflowStatus = OUTCOME_STATUS[entry.status];
    return workflowStatus ? { workflowStatus, blockingStep: null } : null;
  },
};
