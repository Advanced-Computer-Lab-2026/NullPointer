import AdvisingSchedule from '../../models/AdvisingSchedule.js';
import ExtraHoursRequest from '../../models/ExtraHoursRequest.js';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_WORKFLOW_STATUSES,
  EXTRA_HOURS_DECISION,
  ROLES,
  SETTLEMENT_STATUS,
} from '../../config/constants.js';

// docs/schema.md, "Workflow status and blocking step for Sprint 2" (REQ-090, 092). Owner: Omar Ahmed.
// An approved extra-hours request waiting for the student's choice makes the student "Awaiting Payment Choice".
// A request deferred to the next installment makes them "Deferred to Next Installment" while the term's advising
// schedule is still a draft (or not started). A deferral blocks nothing, so once the schedule moves on (Ready for
// Student Review or Processed) this rule steps aside and the schedule, slot-change and ready-to-process rules decide;
// the charge stays on the next installment.
const SCHEDULE_MOVED_ON = [
  ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW,
  ADVISING_SCHEDULE_STATUS.PROCESSED,
];

export default {
  name: 'settlement',
  priority: 50, // docs/schema.md: a rule for an open request uses 50
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const approved = { student: student._id, status: EXTRA_HOURS_DECISION.APPROVED };

    const awaiting = await ExtraHoursRequest.exists({
      ...approved,
      'settlement.status': SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    });
    if (awaiting) {
      return {
        workflowStatus: ADVISING_WORKFLOW_STATUSES.AWAITING_PAYMENT_CHOICE,
        blockingStep: 'Student payment choice',
      };
    }

    const deferredFilter = {
      ...approved,
      'settlement.status': SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
    };
    // a cheap check first: most students have no deferral, so their terms are never read
    if (!(await ExtraHoursRequest.exists(deferredFilter))) return null;
    const deferred = await ExtraHoursRequest.find(deferredFilter, 'term').lean();
    const movedOn = await AdvisingSchedule.find(
      {
        student: student._id,
        term: { $in: deferred.map((r) => r.term) },
        status: { $in: SCHEDULE_MOVED_ON },
      },
      'term',
    ).lean();
    const movedOnTerms = new Set(movedOn.map((s) => String(s.term)));
    if (deferred.every((r) => movedOnTerms.has(String(r.term)))) return null;
    return {
      workflowStatus: ADVISING_WORKFLOW_STATUSES.DEFERRED_TO_NEXT_INSTALLMENT,
      blockingStep: 'Awaiting settlement (next installment)',
    };
  },
};
