import mongoose from 'mongoose';
import GraduationPlan from '../models/GraduationPlan.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import { ApiError } from '../utils/ApiError.js';
import {
  CREDIT_HOUR_LIMITS,
  EXIT_EXAM_STATUS,
  GRADUATION_PLAN_STATUS,
  ROLES,
} from '../config/constants.js';
import { findViewableStudent, getAcademicHistory } from './academicHistory.service.js';
import { checkPlanTerms } from './graduationPlanRules.js';

// TEMP copy of REQ-059. When Abdulrahman's creditRules.service.js is in dev, change this one import to
// './creditRules.service.js' and delete graduationPlan.creditLimit.js.
import { allowedCreditHours } from './graduationPlan.creditLimit.js';

// REQ-103 (Advisor): create a graduation plan. The advisor assigns every remaining course to the next Winter, Spring
// or Summer term; this file checks the choice (graduationPlanRules.js) and saves it as a draft.
// REQ-104 (Advisor): update a draft plan. Only the advisor assigned to the student may create the plan (like REQ-062).

// The plan always has these three terms, in this order. TODO: confirm with the PM.
export const PLAN_SEASONS = ['Winter', 'Spring', 'Summer'];

// The plan runs in the student's last year, so the credit-hour allowance of semester 9 applies to all three terms
// (24 hours, less on probation), whatever semester the student is in now. TODO: confirm with the PM.
export const PLAN_SEMESTER = 9;

const idOf = (value) => String(value?._id ?? value ?? '');

const DRAFT_EXISTS = 'You already have a draft graduation plan for this student';
const PLAN_NOT_FOUND = 'Graduation plan not found';
const NOT_A_DRAFT = 'A submitted plan can no longer be updated';

// The credit-hour limit of the term at position n (1 = Winter, 2 = Spring, 3 = Summer): the last-year allowance for
// every term. Approved extra hours (checked against the maximum by the extra-hours requirement) go to Winter only.
function termLimitFor(student) {
  const baseHours =
    allowedCreditHours({ ...student, currentSemester: PLAN_SEMESTER }) ??
    CREDIT_HOUR_LIMITS.maximumHours;
  const activeExtraHours = 0; // TODO: Eslam's approved and activated extra hours (REQ-083 onward).
  return (n) => (n === 1 ? baseHours + activeExtraHours : baseHours);
}

// Only the advisor the student is assigned to may work on the student's plan (like REQ-062).
function assertAssignedAdvisor(student, viewer) {
  if (idOf(student.advisor) !== idOf(viewer._id)) {
    throw ApiError.forbidden(
      'You can only create graduation plans for advising students assigned to you',
    );
  }
}

// The latest APPROVED exit exam of the student (REQ-108 and 109 create and decide the request), or null.
const findApprovedExitExam = (studentId) =>
  ExitExamRequest.findOne({ student: studentId, status: EXIT_EXAM_STATUS.APPROVED })
    .sort({ decidedAt: -1 })
    .lean();

// REQ-103: what the create-plan page shows next to the remaining courses. An approved exit exam lets ONE failed
// course stay unassigned (the rule is applied by createGraduationPlan; the page only explains it). Same access as creating.
export async function getApprovedExitExam(viewer, studentRef) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }
  const student = await findViewableStudent(viewer, studentRef);
  assertAssignedAdvisor(student, viewer);

  const approved = await findApprovedExitExam(student._id);
  if (!approved) return { exitExam: null };
  const { _id, courseCode, reason, decidedAt, responseNote } = approved;
  return { exitExam: { _id, courseCode, reason, decidedAt, responseNote } };
}

// REQ-103 and REQ-104: the draft this advisor already saved for the student, or null. The page opens it for editing, so
// a plan saved earlier is found again. A draft is private to the advisor who created it. Same access as creating.
export async function getDraftPlan(viewer, studentRef) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }
  const student = await findViewableStudent(viewer, studentRef);
  assertAssignedAdvisor(student, viewer);

  const plan = await GraduationPlan.findOne({
    student: student._id,
    advisor: viewer._id,
    status: GRADUATION_PLAN_STATUS.DRAFT,
  }).lean();
  return { plan };
}

// REQ-103. `terms` = [{ season, courseCodes }]: the advisor's choice for every remaining course.
export async function createGraduationPlan(viewer, studentId, { terms: requestedTerms = [] } = {}) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }

  const student = await findViewableStudent(viewer, studentId);
  assertAssignedAdvisor(student, viewer);

  // 1. The courses the student still needs (REQ-054).
  const { remainingCourses, remainingNote } = await getAcademicHistory(viewer, studentId);
  if (remainingNote) throw ApiError.badRequest(remainingNote);
  if (remainingCourses.length === 0) {
    throw ApiError.badRequest('This student has no remaining courses');
  }

  // 2. One draft per advisor and student: pressing "Create" twice must not make two drafts.
  const existing = await GraduationPlan.findOne({
    student: student._id,
    advisor: viewer._id,
    status: GRADUATION_PLAN_STATUS.DRAFT,
  }).lean();

  if (existing) throw ApiError.conflict(DRAFT_EXISTS);

  // 3. An approved exit exam may replace the one failed course (REQ-108 and 109 create and decide the request).
  const approved = await findApprovedExitExam(student._id);

  // 4. Check the advisor's choice: every remaining course placed, seasons, prerequisites and hours respected.
  const { terms, exitExamCourseCode } = checkPlanTerms({
    requestedTerms,
    remainingCourses,
    seasons: PLAN_SEASONS,
    limitFor: termLimitFor(student),
    requireComplete: true,
    exitExamCourseCode: approved?.courseCode ?? null,
  });

  // 5. Save the plan as a private draft. The request is linked only when the exit exam really replaced a course.
  try {
    return await GraduationPlan.create({
      student: student._id,
      advisor: viewer._id,
      status: GRADUATION_PLAN_STATUS.DRAFT,
      terms,
      exitExamRequest: exitExamCourseCode ? approved._id : null,
      history: [
        {
          status: GRADUATION_PLAN_STATUS.DRAFT,
          by: viewer._id,
          at: new Date(),
          note: 'Plan created',
        },
      ],
    });
  } catch (error) {
    // Two requests at the same moment can both pass the check above; if a unique index is added later, this catches it.
    if (error?.code === 11000) throw ApiError.conflict(DRAFT_EXISTS);
    throw error;
  }
}

// REQ-104: replace the terms of a draft plan that the viewer created. `terms` = [{ season, courseCodes }].
export async function updateGraduationPlan(viewer, planId, { terms: requestedTerms = [] } = {}) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can update a graduation plan');
  }
  if (!mongoose.isValidObjectId(planId)) throw ApiError.notFound(PLAN_NOT_FOUND);

  // A draft is private to its creator (REQ-106): another advisor gets the same "not found" as for a missing plan.
  const plan = await GraduationPlan.findById(planId).lean();
  if (!plan || idOf(plan.advisor) !== idOf(viewer._id)) throw ApiError.notFound(PLAN_NOT_FOUND);
  if (plan.status !== GRADUATION_PLAN_STATUS.DRAFT) throw ApiError.conflict(NOT_A_DRAFT);

  const { student, remainingCourses, remainingNote } = await getAcademicHistory(
    viewer,
    idOf(plan.student),
  );
  if (remainingNote) throw ApiError.badRequest(remainingNote);

  // A draft may be unfinished (REQ-106): completeness is checked when the plan is created and submitted.
  const { terms } = checkPlanTerms({
    requestedTerms,
    remainingCourses,
    seasons: PLAN_SEASONS,
    limitFor: termLimitFor(student),
  });

  // The status is part of the filter: if the plan was submitted a moment ago, nothing is changed.
  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, advisor: viewer._id, status: GRADUATION_PLAN_STATUS.DRAFT },
    {
      $set: { terms },
      $push: {
        history: {
          status: GRADUATION_PLAN_STATUS.DRAFT,
          by: viewer._id,
          at: new Date(),
          note: 'Plan updated',
        },
      },
    },
    { new: true, runValidators: true },
  );
  if (!updated) throw ApiError.conflict(NOT_A_DRAFT);

  return updated;
}
