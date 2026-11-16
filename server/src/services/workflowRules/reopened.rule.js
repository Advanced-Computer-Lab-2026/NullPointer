import AdvisingSchedule from '../../models/AdvisingSchedule.js';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_WORKFLOW_STATUSES,
  ROLES,
} from '../../config/constants.js';

// REQ-082: a processed schedule that was reopened is a draft again. Until it is marked Ready for Student Review
// again, the student is "Reopened" and waits for the advisor (docs/schema.md, workflow table: priority 60).
export default {
  name: 'reopened',
  priority: 60,
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const schedule = await AdvisingSchedule.findOne({ student: student._id })
      .sort({ createdAt: -1 })
      .select('status reopenedAt')
      .lean();
    if (schedule?.status !== ADVISING_SCHEDULE_STATUS.DRAFT || !schedule.reopenedAt) return null;
    return {
      workflowStatus: ADVISING_WORKFLOW_STATUSES.REOPENED,
      blockingStep: 'Advisor to update the reopened schedule',
    };
  },
};
