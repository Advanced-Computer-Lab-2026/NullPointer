import AdvisingSchedule from '../../models/AdvisingSchedule.js';
import SlotChangeRequest from '../../models/SlotChangeRequest.js';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_WORKFLOW_STATUSES,
  ROLES,
  SLOT_CHANGE_STATUS,
} from '../../config/constants.js';

// REQ-006/REQ-040: while a slot-change request of the student's Ready for Student Review schedule waits for a decision,
// the student is "Change Request Pending" (docs/schema.md, workflow table: a rule for an open request uses 50).
// Once every request is decided or withdrawn, this rule steps aside: readyToProcess.rule.js or the base schedule rule
// decides. The slot-change services already call recomputeWorkflowState after each submit, withdrawal and decision.
// A pending extra-hours or mandatory-removal request (also 50) wins the tie by file name: "Pending Approval".
export default {
  name: 'slotChange',
  priority: 50,
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const schedule = await AdvisingSchedule.findOne({ student: student._id })
      .sort({ createdAt: -1 })
      .select('status')
      .lean();
    if (schedule?.status !== ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW) return null;
    const pending = await SlotChangeRequest.exists({
      advisingSchedule: schedule._id,
      status: SLOT_CHANGE_STATUS.PENDING,
    });
    if (!pending) return null;
    return {
      workflowStatus: ADVISING_WORKFLOW_STATUSES.CHANGE_REQUEST_PENDING,
      blockingStep: 'Slot-change request decision',
    };
  },
};
