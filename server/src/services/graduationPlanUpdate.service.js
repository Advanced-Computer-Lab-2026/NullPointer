import mongoose from 'mongoose';
import GraduationPlan from '../models/GraduationPlan.js';
import { ApiError } from '../utils/ApiError.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { findViewableStudent, getAcademicHistory } from './academicHistory.service.js';
import { checkPlanTerms, exitExamCovers } from './graduationPlanRules.js';
import {
  NOT_A_DRAFT,
  NO_TERM_LEFT,
  PLAN_NOT_FOUND,
  approvedExtraHours,
  findApprovedExitExam,
  idOf,
  plannedTermsFor,
} from './graduationPlan.service.js';

// REQ-104: update a draft graduation plan. (Creating is in graduationPlanSave.service.js.)
// Like creating, the courses may stay unassigned; seasons, prerequisites and credit-hour limits are still checked.
// Only the advisor who created the draft can update it. Nothing is written when the advisor changed nothing.

// One planned term reduced to what the advisor chose, so a saved plan and a new choice can be compared.
const choiceOf = ({ season, semester, courseCodes }) =>
  `${season}|${semester}|${[...courseCodes].sort().join(',')}`;

// True when the new terms hold the same courses in the same terms as the saved ones.
const sameChoices = (savedTerms, newTerms) => {
  const saved = savedTerms.map(choiceOf).sort();
  const next = newTerms.map(choiceOf).sort();
  return saved.length === next.length && saved.every((choice, index) => choice === next[index]);
};

// `terms` = [{ season, semester, courseCodes }]. Returns { plan, changed }: `changed` is false when nothing was new.
export async function updateGraduationPlan(
  viewer,
  planId,
  { terms: requestedTerms = [], coveredByExitExam = false } = {},
) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can update a graduation plan');
  }
  if (!mongoose.isValidObjectId(planId)) throw ApiError.notFound(PLAN_NOT_FOUND);

  // A draft is private to its creator (REQ-106): another advisor gets the same "not found" as for a missing plan.
  const plan = await GraduationPlan.findById(planId).lean();
  if (!plan || idOf(plan.advisor) !== idOf(viewer._id)) throw ApiError.notFound(PLAN_NOT_FOUND);

  // The plan's student: its current semester and GPA decide the remaining terms and their limits.
  const student = await findViewableStudent(viewer, idOf(plan.student));

  if (plan.status !== GRADUATION_PLAN_STATUS.DRAFT) throw ApiError.conflict(NOT_A_DRAFT);

  const { remainingCourses, remainingNote } = await getAcademicHistory(viewer, idOf(plan.student));
  if (remainingNote) throw ApiError.badRequest(remainingNote);

  const plannedTerms = await plannedTermsFor(student, await approvedExtraHours(student._id));
  if (plannedTerms.length === 0 && remainingCourses.length > 0) {
    throw ApiError.badRequest(NO_TERM_LEFT);
  }

  const approved = await findApprovedExitExam(student._id);
  const { terms } = checkPlanTerms({
    requestedTerms,
    remainingCourses,
    plannedTerms,
    requireComplete: false,
    exitExamCourseCode: approved?.courseCode ?? null,
  });

  // Only save when there is something new: the same courses in the same terms (and the same exit exam link) change nothing.
  // Linked only when the exam really can replace the course: a failed remaining course not placed in a term.
  const exitExamRequest =
    coveredByExitExam &&
    approved &&
    exitExamCovers({ exitExamCourseCode: approved.courseCode, remainingCourses, terms })
      ? approved._id
      : null;
  if (sameChoices(plan.terms, terms) && idOf(plan.exitExamRequest) === idOf(exitExamRequest)) {
    return { plan, changed: false };
  }

  // The status is part of the filter: if the plan was submitted a moment ago, nothing is changed.
  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, advisor: viewer._id, status: GRADUATION_PLAN_STATUS.DRAFT },
    {
      // The exit exam is linked only while it really replaces the failed course (the advisor may place that course).
      $set: { terms, exitExamRequest },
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

  return { plan: updated, changed: true };
}
