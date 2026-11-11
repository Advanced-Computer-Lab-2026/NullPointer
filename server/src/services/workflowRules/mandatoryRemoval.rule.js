import MandatoryRemovalRequest from '../../models/MandatoryRemovalRequest.js';
import {
  ADVISING_WORKFLOW_STATUSES,
  MANDATORY_REMOVAL_STATUS,
  ROLES,
} from '../../config/constants.js';

// REQ-064: while a mandatory-course removal request waits for the Coordinator, the advising student is
// "Pending Approval" (blocking step "Approval pending"). Once it is decided, no request is pending any more,
// this rule steps aside and the base schedule rule decides the status again.
// The extra-hours requests (Eslam, approval.rule.js) give the same status, so the two never disagree.
export default {
  name: 'mandatoryRemoval',
  priority: 50, // docs/schema.md: a rule for an open request uses 50 ("Reopened" uses 60)
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const waiting = await MandatoryRemovalRequest.exists({
      student: student._id,
      status: MANDATORY_REMOVAL_STATUS.PENDING,
    });
    if (!waiting) return null;
    return {
      workflowStatus: ADVISING_WORKFLOW_STATUSES.PENDING_APPROVAL,
      blockingStep: 'Approval pending',
    };
  },
};
