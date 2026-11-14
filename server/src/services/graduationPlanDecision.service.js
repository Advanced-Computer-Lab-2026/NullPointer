import GraduationPlan from '../models/GraduationPlan.js';
import { ApiError } from '../utils/ApiError.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { ALREADY_ACCEPTED, PLAN_NOT_FOUND, findAcceptedPlan } from './graduationPlan.service.js';

// REQ-113: the Coordinator accepts or rejects a SUBMITTED graduation plan, always with a response note. Any Coordinator
// can decide any submitted plan. The plan rules (credit hours, prerequisites, completeness) were checked at submit and
// are not run again; the exit exam requests are not touched. Listing and opening the submitted plans is REQ-110 to 112.
// No notification is sent here: telling the advisor is REQ-120.

// "rejected" is a decision only: there is no such plan status. A rejection sends the plan back to draft.
export const REJECTED_DECISION = 'rejected';

export const NOT_SUBMITTED = 'Only a submitted graduation plan can be decided';

const DUPLICATE_KEY = 11000; // MongoDB's error code when a unique index refuses a write
const ADVISOR_HAS_DRAFT = 'The advisor already has another draft graduation plan for this student';

export async function decideGraduationPlan(viewer, planId, { decision, responseNote }) {
  if (viewer.role !== ROLES.COORDINATOR) {
    throw ApiError.forbidden('Only a Coordinator can decide a graduation plan');
  }

  // 1. The plan.
  const plan = await GraduationPlan.findById(planId).lean();
  if (!plan) throw ApiError.notFound(PLAN_NOT_FOUND);

  // 2. Only a submitted plan can be decided: a draft was never sent, an accepted plan is final.
  if (plan.status !== GRADUATION_PLAN_STATUS.SUBMITTED) throw ApiError.conflict(NOT_SUBMITTED);

  const accepting = decision === GRADUATION_PLAN_STATUS.ACCEPTED;

  // 3. A student has one accepted plan, whichever advisor made it. Rejecting is always allowed, so the Coordinator can
  // close a plan that can no longer be accepted.
  if (accepting && (await findAcceptedPlan(plan.student)))
    throw ApiError.conflict(ALREADY_ACCEPTED);

  // Accept: the plan is final. Reject: it goes back to draft, still owned by the advisor who made it (its `advisor` is
  // not touched), so it is private to that advisor again. The terms and the exit exam link stay as they are. The
  // history has no "rejected" status, so the rejection entry carries the status the plan goes back to (draft), the
  // Coordinator who decided and the note. The status is part of the filter: if the plan was decided a moment ago,
  // nothing is changed.
  const status = accepting ? GRADUATION_PLAN_STATUS.ACCEPTED : GRADUATION_PLAN_STATUS.DRAFT;
  const now = new Date();
  let decided;
  try {
    decided = await GraduationPlan.findOneAndUpdate(
      { _id: plan._id, status: GRADUATION_PLAN_STATUS.SUBMITTED },
      {
        $set: { status, decidedBy: viewer._id, decidedAt: now, responseNote },
        $push: { history: { status, by: viewer._id, at: now, note: responseNote } },
      },
      { new: true },
    );
  } catch (error) {
    // The unique draft index refuses a second draft of the same advisor and student.
    if (error?.code === DUPLICATE_KEY) throw ApiError.conflict(ADVISOR_HAS_DRAFT);
    throw error;
  }
  if (!decided) throw ApiError.conflict(NOT_SUBMITTED);

  return decided;
}
