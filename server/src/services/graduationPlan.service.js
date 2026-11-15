import GraduationPlan from '../models/GraduationPlan.js';
import ExitExamRequest from '../models/ExitExamRequest.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import Term from '../models/Term.js';
import { ApiError } from '../utils/ApiError.js';
import {
  CREDIT_HOUR_LIMITS,
  EXIT_EXAM_STATUS,
  EXTRA_HOURS_DECISION,
  GRADUATION_PLAN_STATUS,
  ROLES,
  SETTLEMENT_STATUS,
  TERM_SEASONS,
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

// Every Summer term holds at most 12 credit hours, whatever the semester.
// Winter and Spring terms use the allowance of their own semester (REQ-059).
export const SUMMER_MAX_HOURS = 12;

export const idOf = (value) => String(value?._id ?? value ?? '');

export const DRAFT_EXISTS = 'You already have a draft graduation plan for this student';
export const ALREADY_SUBMITTED = 'You already submitted a graduation plan for this student';
export const ALREADY_ACCEPTED = 'A graduation plan for this student was already accepted';

// Why a student is closed to this advisor: an accepted plan (any advisor) or this advisor's own submitted plan.
export const blockedMessage = (plan) =>
  plan.status === 'accepted' ? ALREADY_ACCEPTED : ALREADY_SUBMITTED;

// The accepted plan of a student, from ANY advisor, or null. One lookup for the page read (getDraftPlan) and for the
// Coordinator's decision (REQ-113).
export const findAcceptedPlan = (studentId) =>
  GraduationPlan.findOne({ student: studentId, status: GRADUATION_PLAN_STATUS.ACCEPTED }).lean();
export const PLAN_NOT_FOUND = 'Graduation plan not found';
export const NOT_A_DRAFT = 'A submitted plan can no longer be updated';
export const NO_TERM_LEFT = 'This student has no term left to plan';

// The academic year after `year`: '2026/2027' -> '2027/2028'.
const nextAcademicYear = (year) => {
  const [from, to] = year.split('/').map(Number);
  return `${from + 1}/${to + 1}`;
};

// The academic term (academic year and season) of each plan term. It is worked out by walking forward from the latest
// term, one term at a time, in the order of the plan: Winter, Spring, Summer, and after a Summer the Winter of the next
// academic year. Every plan term takes the first term of its season met on the way. With no latest term there is no
// academic term to name: every entry is null.
export function academicTermsOf(planTerms, latestTerm) {
  if (!latestTerm) return planTerms.map(() => null);
  let { season, academicYear } = latestTerm;
  return planTerms.map((planTerm) => {
    do {
      const next = (TERM_SEASONS.indexOf(season) + 1) % TERM_SEASONS.length;
      if (next === 0) academicYear = nextAcademicYear(academicYear);
      season = TERM_SEASONS[next];
    } while (season !== planTerm.season);
    return { academicYear, season };
  });
}

// The extra hours of one academic term (REQ-083 onward, Eslam): the student's APPROVED extra-hours requests for that
// term whose settlement is paid or deferred to the next installment; the largest eligibility.hoursAboveAllowance wins.
// 0 when there is no such request, or no Term document for that academic term.
async function extraHoursOfTerm(studentId, academicTerm) {
  if (!academicTerm) return 0;
  const term = await Term.findOne(academicTerm).lean();
  if (!term) return 0;

  const requests = await ExtraHoursRequest.find({
    student: studentId,
    term: term._id,
    status: EXTRA_HOURS_DECISION.APPROVED,
    'settlement.status': {
      $in: [SETTLEMENT_STATUS.PAID, SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT],
    },
  })
    .select('eligibility.hoursAboveAllowance')
    .lean();
  return Math.max(0, ...requests.map((request) => request.eligibility?.hoursAboveAllowance ?? 0));
}

// The credit-hour limit of one term: a Summer has its own maximum; Winter and Spring use the allowance of their
// semester (lower on probation). A semester the workbook gives no allowance for uses the absolute maximum.
function termLimit(student, { season, semester }) {
  if (season === 'Summer') return SUMMER_MAX_HOURS;
  return (
    getCreditHourAllowance({ ...student, currentSemester: semester }).hours ??
    CREDIT_HOUR_LIMITS.maximumHours
  );
}

// The student's remaining terms in order, each with its limit: [{ season, semester, limit }]. The season of the term
// the student is in now is the season of the latest academic term (it decides whether this year's Summer is still
// ahead). Each term's limit is its own limit plus the extra hours of that same term (see extraHoursOfTerm).
export async function plannedTermsFor(student) {
  const latestTerm = await findLatestTerm();
  const planTerms = remainingTerms(student.currentSemester, latestTerm?.season ?? null);
  const academicTerms = academicTermsOf(planTerms, latestTerm);
  return Promise.all(
    planTerms.map(async (term, index) => ({
      ...term,
      limit: termLimit(student, term) + (await extraHoursOfTerm(student._id, academicTerms[index])),
    })),
  );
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

  return { terms: await plannedTermsFor(student) };
}

// REQ-103: what the create-plan page shows next to the remaining courses. An approved exit exam lets ONE failed
// course stay unassigned (the rule is applied by createGraduationPlan; the page only explains it). Same access as creating.
export async function getApprovedExitExam(viewer, studentRef) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }
  const student = await findViewableStudent(viewer, studentRef);

  const approved = await findApprovedExitExam(student._id);
  if (!approved) {
    // REQ-109: with no approved exit exam, an advisor whose LATEST request for the student was rejected gets it back
    // (`rejectedExitExam`), with the Coordinator's note.
    const latest = await ExitExamRequest.findOne({ student: student._id, advisor: viewer._id })
      .sort({ createdAt: -1 })
      .lean();
    if (latest?.status !== EXIT_EXAM_STATUS.REJECTED) return { exitExam: null };
    const { _id, courseCode, reason, decidedAt, responseNote } = latest;
    return {
      exitExam: null,
      rejectedExitExam: { _id, courseCode, reason, decidedAt, responseNote },
    };
  }
  const { _id, courseCode, reason, decidedAt, responseNote } = approved;
  return { exitExam: { _id, courseCode, reason, decidedAt, responseNote } };
}

// REQ-103 and REQ-104: the draft this advisor already saved for the student, or null. The page opens it for editing, so
// a plan saved earlier is found again. A draft is private: only the advisor who created it gets it back.
// With no draft, the plan this advisor already SUBMITTED for the student is answered instead (REQ-107), so the advisor
// sees it, read-only. An ACCEPTED plan of any advisor closes the student: its owner gets the plan. Every other advisor
// gets their OWN draft or submitted plan, marked `acceptedElsewhere: true` (the page shows it read-only, with a line that
// the student already has an accepted plan); with neither, they only get { status: 'accepted', terms: [], hidden: true }
// (the student is closed; the accepted plan stays private). Another advisor's draft or submitted plan is never answered.
export async function getDraftPlan(viewer, studentRef) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }
  const student = await findViewableStudent(viewer, studentRef);

  // An accepted plan of ANY advisor closes the student: it is answered first, so the page can say from the start that
  // no plan can be created or submitted.
  const accepted = await findAcceptedPlan(student._id);
  if (accepted && idOf(accepted.advisor) === idOf(viewer._id)) return { plan: accepted };

  // This advisor's own plan: the draft, or else the submitted one.
  const own =
    (await GraduationPlan.findOne({
      student: student._id,
      advisor: viewer._id,
      status: GRADUATION_PLAN_STATUS.DRAFT,
    }).lean()) ??
    (await GraduationPlan.findOne({
      student: student._id,
      advisor: viewer._id,
      status: GRADUATION_PLAN_STATUS.SUBMITTED,
    }).lean());

  if (!accepted) return { plan: own };
  // Another advisor's plan was accepted: the advisor still sees their own plan, but cannot act on it.
  if (own) return { plan: { ...own, acceptedElsewhere: true } };
  return {
    plan: { _id: accepted._id, status: GRADUATION_PLAN_STATUS.ACCEPTED, terms: [], hidden: true },
  };
}
