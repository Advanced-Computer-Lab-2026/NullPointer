import AdvisingSchedule from '../../models/AdvisingSchedule.js';
import {
  ADVISING_WORKFLOW_STATUSES,
  EXTRA_HOURS_DECISION,
  ROLES,
} from '../../config/constants.js';

// REQ-083/087: while an extra-hours request waits for the Coordinator's decision, the advising student is
// "Pending Approval". Once it is approved or rejected this rule stops applying and the next rule decides
// (after approval: the settlement rule, REQ-090 to 095; otherwise the advising schedule rule).
// Mandatory-removal requests (Abdelrahman Ossama) can add their check here.
export default {
  name: 'approval',
  priority: 50, // docs/schema.md: a rule for an open request uses 50
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const pending = await AdvisingSchedule.exists({
      student: student._id,
      extraCreditRequests: { $elemMatch: { 'decision.status': EXTRA_HOURS_DECISION.PENDING } },
    });
    if (!pending) return null;
    return {
      workflowStatus: ADVISING_WORKFLOW_STATUSES.PENDING_APPROVAL,
      blockingStep: 'Approval pending',
    };
  },
};
