import ExtraHoursRequest from '../../models/ExtraHoursRequest.js';
import {
  ADVISING_WORKFLOW_STATUSES,
  EXTRA_HOURS_DECISION,
  ROLES,
} from '../../config/constants.js';

// docs/schema.md, "Workflow status and blocking step for Sprint 2": while an extra-hours request waits for the
// Coordinator's decision (REQ-083/087), the advising student is "Pending Approval". Once it is decided or withdrawn,
// this rule stops applying and the next one decides (after approval: settlement.rule.js, REQ-090 to 095).
// Mandatory-removal requests (Abdelrahman Ossama) add their check here.
export default {
  name: 'approval',
  priority: 50, // docs/schema.md: a rule for an open request uses 50
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const pending = await ExtraHoursRequest.exists({ student: student._id, status: EXTRA_HOURS_DECISION.PENDING });
    if (!pending) return null;
    return {
      workflowStatus: ADVISING_WORKFLOW_STATUSES.PENDING_APPROVAL,
      blockingStep: 'Approval pending',
    };
  },
};
