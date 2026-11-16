import AdvisingSchedule from '../../models/AdvisingSchedule.js';
import SlotChangeRequest from '../../models/SlotChangeRequest.js';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_WORKFLOW_STATUSES,
  ROLES,
  SLOT_CHANGE_STATUS,
} from '../../config/constants.js';

// REQ-006: "Ready to Process" (blocking step "Advisor to process the schedule"). The workbook names the status but
// not when it applies, so the team's rule is:
//   the schedule is Ready for Student Review, the student has reacted to it with at least one slot-change request
//   in this review round, and none of those requests is pending any more (each was approved, rejected or withdrawn).
// Then nothing waits on the student or on a decision: the next step is the advisor's (REQ-081).
// A schedule the student has not reacted to stays "Ready for Student Review" (base rule, priority 10).
// "This review round": requests made after the last reopening, so a reopened schedule that is marked ready again
// starts at "Ready for Student Review".
// Priority 20: above the base schedule rule (10), below every open request (50), so a pending slot change, approval
// or settlement still wins.
export default {
  name: 'readyToProcess',
  priority: 20,
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const schedule = await AdvisingSchedule.findOne({ student: student._id })
      .sort({ createdAt: -1 })
      .select('status reopenedAt')
      .lean();
    if (schedule?.status !== ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW) return null;

    const round = { advisingSchedule: schedule._id };
    if (schedule.reopenedAt) round.createdAt = { $gt: schedule.reopenedAt };
    const [pending, closed] = await Promise.all([
      SlotChangeRequest.exists({ ...round, status: SLOT_CHANGE_STATUS.PENDING }),
      SlotChangeRequest.exists({ ...round, status: { $ne: SLOT_CHANGE_STATUS.PENDING } }),
    ]);
    if (pending || !closed) return null;
    return {
      workflowStatus: ADVISING_WORKFLOW_STATUSES.READY_TO_PROCESS,
      blockingStep: 'Advisor to process the schedule',
    };
  },
};
