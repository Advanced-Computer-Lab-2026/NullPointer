import GraduationPlan from '../models/GraduationPlan.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { notifyStudent } from './notification.service.js';
import { EXIT_EXAM_STATUS, GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { findViewableStudent, getAcademicHistory } from './academicHistory.service.js';
import { checkPlanTerms } from './graduationPlanRules.js';
import {
  ALREADY_ACCEPTED,
  PLAN_NOT_FOUND,
  findAcceptedPlan,
  plannedTermsFor,
} from './graduationPlan.service.js';

// REQ-113: the Coordinator accepts or rejects a SUBMITTED graduation plan, always with a response note. Any Coordinator
// can decide any submitted plan. Acceptance is final and confirms the student can finish within one year, so the plan is
// checked again with the REQ-107 rules on the student's record as it is NOW (it may have changed since the advisor
// submitted). Rejecting is never checked: it sends the plan back to the advisor to correct. The exit exam requests are
// not touched. Listing and opening the submitted plans is REQ-110 to 112.
// After the decision is saved the student is told (REQ-117, `graduationPlan.decided`), for an acceptance and for a
// rejection, with the Coordinator's note. Telling the advisor is REQ-120.

// "rejected" is a decision only: there is no such plan status. A rejection sends the plan back to draft.
export const REJECTED_DECISION = 'rejected';

export const NOT_SUBMITTED = 'Only a submitted graduation plan can be decided';
export const NO_LONGER_VALID =
  "This plan no longer fits the student's record, so it cannot be accepted. Reject it so the advisor can correct it";

const DUPLICATE_KEY = 11000; // MongoDB's error code when a unique index refuses a write
const ADVISOR_HAS_DRAFT = 'The advisor already has another draft graduation plan for this student';
const RULES_PREFIX = 'Cannot save the plan: ';

// The REQ-107 submit check, run again on the saved terms. Every remaining course must still be placed (only the failed
// course of the linked, approved exit exam may stay out), in a remaining term of the student, within its limit, in a
// season the course is offered in and after its prerequisites. Throws 409 with every problem found.
async function recheckPlan(viewer, plan) {
  const studentRef = String(plan.student);
  const student = await findViewableStudent(viewer, studentRef);
  const { remainingCourses, remainingNote } = await getAcademicHistory(viewer, studentRef);
  if (remainingNote) throw ApiError.conflict(`${NO_LONGER_VALID}: ${remainingNote}`);

  const plannedTerms = await plannedTermsFor(student);
  const exitExam = plan.exitExamRequest
    ? await ExitExamRequest.findById(plan.exitExamRequest).lean()
    : null;
  const exitExamCourseCode =
    exitExam?.status === EXIT_EXAM_STATUS.APPROVED ? exitExam.courseCode : null;

  try {
    checkPlanTerms({
      requestedTerms: (plan.terms ?? []).map(({ season, semester, courseCodes }) => ({
        season,
        semester,
        courseCodes,
      })),
      remainingCourses,
      plannedTerms,
      requireComplete: true,
      exitExamCourseCode,
    });
  } catch (error) {
    if (error?.statusCode !== 400) throw error;
    const problems = String(error.message).replace(RULES_PREFIX, '');
    throw ApiError.conflict(`${NO_LONGER_VALID}: ${problems}`);
  }
}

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

  if (accepting) {
    // 3. A student has one accepted plan, whichever advisor made it. Rejecting is always allowed, so the Coordinator
    // can close a plan that can no longer be accepted.
    if (await findAcceptedPlan(plan.student)) throw ApiError.conflict(ALREADY_ACCEPTED);
    // 4. The plan must still hold on the student's record of today.
    await recheckPlan(viewer, plan);
  }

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
      { returnDocument: 'after' },
    );
  } catch (error) {
    // A unique index refused the write: for an acceptance, another plan of the student was accepted a moment ago (one
    // accepted plan per student); for a rejection, the advisor already has a draft for the student (one draft each).
    if (error?.code === DUPLICATE_KEY) {
      throw ApiError.conflict(accepting ? ALREADY_ACCEPTED : ADVISOR_HAS_DRAFT);
    }
    throw error;
  }
  if (!decided) throw ApiError.conflict(NOT_SUBMITTED);

  await notifyStudent('graduationPlan.decided', plan.student, {
    actor: viewer._id,
    requestId: plan._id,
    decision: accepting ? GRADUATION_PLAN_STATUS.ACCEPTED : REJECTED_DECISION,
    note: responseNote,
  });
  return decided;
}
