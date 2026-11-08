import AdvisingSchedule from '../../models/AdvisingSchedule.js';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_WORKFLOW_STATUSES,
  ROLES,
} from '../../config/constants.js';

// Base rule for advising students: the status follows the latest advising schedule (the same mapping the advising
// schedule service writes today). Other areas add rules with a higher priority, for example "a slot-change request is pending".
const BY_SCHEDULE_STATUS = {
  [ADVISING_SCHEDULE_STATUS.DRAFT]: {
    workflowStatus: ADVISING_WORKFLOW_STATUSES.DRAFT,
    blockingStep: 'Advisor to complete the draft',
  },
  [ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW]: {
    workflowStatus: ADVISING_WORKFLOW_STATUSES.READY_FOR_STUDENT_REVIEW,
    blockingStep: 'Student review or slot-change request',
  },
  [ADVISING_SCHEDULE_STATUS.PROCESSED]: {
    workflowStatus: ADVISING_WORKFLOW_STATUSES.PROCESSED,
    blockingStep: null,
  },
};

export default {
  name: 'advisingSchedule',
  priority: 10,
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const schedule = await AdvisingSchedule.findOne({ student: student._id })
      .sort({ createdAt: -1 })
      .select('status')
      .lean();
    return schedule ? (BY_SCHEDULE_STATUS[schedule.status] ?? null) : null;
  },
};
