import { ApiError } from '../utils/ApiError.js';
import { ADVISING_SCHEDULE_STATUS, ROLES } from '../config/constants.js';
import { isAdvisingOpen } from './preference.service.js';

// Who may change an advising draft (slots REQ-074 to 078, mandatory courses REQ-063, other courses REQ-071/072).
// Before the advising deadline: the assigned Advisor or the Coordinator. After it: only the Coordinator, and only a
// schedule that was reopened (REQ-082, team decision; docs/schema.md AdvisingSchedule). Kept here so every draft
// endpoint applies the same rule.

const termLabel = (term) => `${term.season} ${term.academicYear}`;
const isCoordinator = (viewer) => viewer?.role === ROLES.COORDINATOR;

/** True when `viewer` may change this draft now. */
export const canEditDraft = (term, schedule, viewer) =>
  schedule.status === ADVISING_SCHEDULE_STATUS.DRAFT &&
  (isAdvisingOpen(term) || (Boolean(schedule.reopenedAt) && isCoordinator(viewer)));

/** True when `viewer` may reopen this processed schedule now (REQ-082). */
export const canReopenSchedule = (term, schedule, viewer) =>
  schedule.status === ADVISING_SCHEDULE_STATUS.PROCESSED &&
  (isAdvisingOpen(term) || isCoordinator(viewer));

/** Throws the reason `viewer` may not change this draft, or returns when they may. */
export function assertDraftEditable(term, schedule, viewer) {
  if (schedule.status !== ADVISING_SCHEDULE_STATUS.DRAFT) {
    throw ApiError.conflict('Only a draft can be edited. Reopen the schedule first');
  }
  if (canEditDraft(term, schedule, viewer)) return;
  throw ApiError.forbidden(
    schedule.reopenedAt
      ? 'After the advising deadline, only the Coordinator can edit a reopened schedule'
      : `The advising deadline for ${termLabel(term)} has passed`,
  );
}
