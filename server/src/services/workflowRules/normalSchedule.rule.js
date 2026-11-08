import Schedule from '../../models/Schedule.js';
import { NORMAL_WORKFLOW_STATUSES, ROLES } from '../../config/constants.js';

// Base rule for normal students: a student with an assigned schedule is "Schedule Assigned" and waits on nothing.
// The swap area adds a rule with a higher priority for "Swap Request Open" and the swap outcomes.
export default {
  name: 'normalSchedule',
  priority: 10,
  async evaluate({ student, role }) {
    if (role !== ROLES.NORMAL_STUDENT) return null;
    const schedule = await Schedule.exists({ student: student._id });
    return schedule
      ? { workflowStatus: NORMAL_WORKFLOW_STATUSES.SCHEDULE_ASSIGNED, blockingStep: null }
      : null;
  },
};
