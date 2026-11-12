import GraduationPlan from '../models/GraduationPlan.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { ApiError } from '../utils/ApiError.js';
import {
  CREDIT_HOUR_LIMITS,
  EXIT_EXAM_STATUS,
  EXTRA_HOURS_DECISION,
  GRADUATION_PLAN_STATUS,
  ROLES,
  SETTLEMENT_STATUS,
} from '../config/constants.js';
import { findViewableStudent } from './academicHistory.service.js';
import { remainingTerms, PROGRAM_SEMESTERS } from './graduationPlanRules.js';
import { findLatestTerm } from './termLookup.js';
import { getCreditHourAllowance } from './creditRules.service.js'; // REQ-059 (the one the advising summary uses)

// REQ-103 and REQ-104 (Advisor): what the plan page reads: the student's remaining terms with their limits, the approved
// exit exam and the draft saved earlier. Saving a plan (create and update) is in graduationPlanSave.service.js.
// Any advisor may plan for any advising student. A draft is private: only the advisor who created it can see it again.

// The seasons a term can have, for validating requests.
export const PLAN_SEASONS = ['Winter', 'Spring', 'Summer'];
export { PROGRAM_SEMESTERS };

// A Summer term holds at most 10 credit hours, the Summer of the graduation year (semesters 9 and 10) at most 12.
// Winter and Spring terms use the allowance of their own semester (REQ-059). TODO: confirm the Summer numbers with the PM.
export const SUMMER_MAX_HOURS = 10;
export const GRADUATION_YEAR_SUMMER_MAX_HOURS = 12;
export const GRADUATION_YEAR_FIRST_SEMESTER = 9;

export const idOf = (value) => String(value?._id ?? value ?? '');

export const DRAFT_EXISTS = 'You already have a draft graduation plan for this student';
export const PLAN_NOT_FOUND = 'Graduation plan not found';
export const NOT_A_DRAFT = 'A submitted plan can no longer be updated';
export const NO_TERM_LEFT = 'This student has no term left to plan';

// REQ-083 onward (Eslam): the hours of the student's latest APPROVED extra-hours request. Last year only: the request
// saved graduatingWithinYear = false when it was made before the last year, so it does not count here. A request whose
// settlement was cancelled, refunded or failed does not count either.
export async function approvedExtraHours(studentId) {
  const request = await ExtraHoursRequest.findOne({
    student: studentId,
    status: EXTRA_HOURS_DECISION.APPROVED,
    'eligibility.graduatingWithinYear': true,
    'settlement.status': {
      $nin: [SETTLEMENT_STATUS.CANCELLED, SETTLEMENT_STATUS.REFUNDED, SETTLEMENT_STATUS.FAILED],
    },
  })
    .select('totalHours')
    .sort({ createdAt: -1 })
    .lean();
  return request?.totalHours ?? 0;
}

// The credit-hour limit of one term: a Summer has its own maximum; Winter and Spring use the allowance of their
// semester (lower on probation). A semester the workbook gives no allowance for uses the absolute maximum.
function termLimit(student, { season, semester }) {
  if (season === 'Summer') {
    return semester >= GRADUATION_YEAR_FIRST_SEMESTER
      ? GRADUATION_YEAR_SUMMER_MAX_HOURS
      : SUMMER_MAX_HOURS;
  }
  return (
    getCreditHourAllowance({ ...student, currentSemester: semester }).hours ??
    CREDIT_HOUR_LIMITS.maximumHours
  );
}

// The student's remaining terms in order, each with its limit: [{ season, semester, limit }]. The season of the term
// the student is in now is the season of the latest academic term (it decides whether this year's Summer is still
// ahead). The approved extra hours go to the first remaining term only (their own maximum is checked by REQ-083).
export async function plannedTermsFor(student, extraHours = 0) {
  const latestTerm = await findLatestTerm();
  return remainingTerms(student.currentSemester, latestTerm?.season ?? null).map((term, index) => ({
    ...term,
    limit: termLimit(student, term) + (index === 0 ? extraHours : 0),
  }));
}

// The latest APPROVED exit exam of the student (REQ-108 and 109 create and decide the request), or null.
export const findApprovedExitExam = (studentId) =>
  ExitExamRequest.findOne({ student: studentId, status: EXIT_EXAM_STATUS.APPROVED })
    .sort({ decidedAt: -1 })
    .lean();

// REQ-103 and REQ-104: the terms the page offers for the student, with the limit of each. Same access as creating.
export async function getPlanTerms(viewer, studentRef) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }
  const student = await findViewableStudent(viewer, studentRef);

  const extraHours = await approvedExtraHours(student._id);
  return { terms: await plannedTermsFor(student, extraHours) };
}

// REQ-103: what the create-plan page shows next to the remaining courses. An approved exit exam lets ONE failed
// course stay unassigned (the rule is applied by createGraduationPlan; the page only explains it). Same access as creating.
export async function getApprovedExitExam(viewer, studentRef) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }
  const student = await findViewableStudent(viewer, studentRef);

  const approved = await findApprovedExitExam(student._id);
  if (!approved) return { exitExam: null };
  const { _id, courseCode, reason, decidedAt, responseNote } = approved;
  return { exitExam: { _id, courseCode, reason, decidedAt, responseNote } };
}

// REQ-103 and REQ-104: the draft this advisor already saved for the student, or null. The page opens it for editing, so
// a plan saved earlier is found again. A draft is private: only the advisor who created it gets it back.
export async function getDraftPlan(viewer, studentRef) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }
  const student = await findViewableStudent(viewer, studentRef);

  const plan = await GraduationPlan.findOne({
    student: student._id,
    advisor: viewer._id,
    status: GRADUATION_PLAN_STATUS.DRAFT,
  }).lean();
  return { plan };
}
