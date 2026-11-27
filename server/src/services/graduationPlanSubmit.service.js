import GraduationPlan from '../models/GraduationPlan.js';
import { ApiError } from '../utils/ApiError.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { findViewableStudent, getAcademicHistory } from './academicHistory.service.js';
import { checkPlanTerms } from './graduationPlanRules.js';
import { notifyEvent } from './notification.service.js';
import {
  ALREADY_SUBMITTED,
  NOT_A_DRAFT,
  blockedMessage,
  findApprovedExitExam,
  plannedTermsFor,
} from './graduationPlan.service.js';

const DUPLICATE_KEY = 11000; // MongoDB's error code when a unique index refuses a write

// REQ-107: submit a finalized graduation plan, with or without a saved draft. The terms the advisor sends are checked
// with every REQ-103 rule (every remaining course placed, seasons, prerequisite order, credit-hour limits, no
// duplicates). If this advisor has a draft for the student, it becomes the submitted plan with the sent terms; if not,
// the submitted plan is created directly. Nothing is created or changed when the check fails.

// REQ-120: the Coordinators hear that a plan waits for their decision. notifyEvent never throws, so a failed
// notification cannot undo or hide the submitted plan.
const tellCoordinators = (viewer, student, plan) =>
  notifyEvent('graduationPlan.submitted', {
    actor: viewer._id,
    requestId: plan._id,
    advisorName: viewer.fullName,
    studentName: student.user?.fullName,
  });

// `terms` = [{ season, semester, courseCodes }]: the full choice on the advisor's screen, never only the changes.
export async function submitGraduationPlan(
  viewer,
  studentId,
  { terms: requestedTerms = [], coveredByExitExam = false } = {},
) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can submit a graduation plan');
  }

  // Any advisor may plan for any advising student (findViewableStudent refuses other students).
  const student = await findViewableStudent(viewer, studentId);

  // An accepted plan of ANY advisor closes the student, and one advisor cannot have two submitted plans for a student.
  // Another advisor's draft or submitted plan does not block: both can wait, and the Coordinator accepts one (REQ-113).
  const blocking = await GraduationPlan.findOne({
    student: student._id,
    $or: [
      { status: GRADUATION_PLAN_STATUS.ACCEPTED },
      { advisor: viewer._id, status: GRADUATION_PLAN_STATUS.SUBMITTED },
    ],
  }).lean();
  if (blocking) throw ApiError.conflict(blockedMessage(blocking));

  const { remainingCourses, remainingNote } = await getAcademicHistory(viewer, studentId);
  if (remainingNote) throw ApiError.badRequest(remainingNote);
  if (remainingCourses.length === 0) {
    throw ApiError.badRequest('This student has no remaining courses');
  }

  const plannedTerms = await plannedTermsFor(student);
  const approved = await findApprovedExitExam(student._id);

  // Every course must be placed; only the failed course of the approved exit exam may stay out, and only when the
  // advisor marked it as covered.
  const { terms, exitExamCourseCode } = checkPlanTerms({
    requestedTerms,
    remainingCourses,
    plannedTerms,
    requireComplete: true,
    exitExamCourseCode: coveredByExitExam && approved ? approved.courseCode : null,
  });
  const exitExamRequest = exitExamCourseCode ? approved._id : null;

  const now = new Date();
  const historyEntry = {
    status: GRADUATION_PLAN_STATUS.SUBMITTED,
    by: viewer._id,
    at: now,
    note: 'Plan submitted',
  };

  // This advisor's own draft for the student, if any: it becomes the submitted plan.
  const draft = await GraduationPlan.findOne({
    student: student._id,
    advisor: viewer._id,
    status: GRADUATION_PLAN_STATUS.DRAFT,
  }).lean();

  try {
    if (draft) {
      // The status is part of the filter: if the draft was submitted or deleted a moment ago, nothing is changed.
      const submitted = await GraduationPlan.findOneAndUpdate(
        { _id: draft._id, advisor: viewer._id, status: GRADUATION_PLAN_STATUS.DRAFT },
        {
          $set: {
            terms,
            status: GRADUATION_PLAN_STATUS.SUBMITTED,
            submittedAt: now,
            exitExamRequest,
            // A draft the Coordinator rejected (REQ-113) still holds that decision; the new submission waits for a new
            // one. The old decision stays in the history.
            decidedBy: null,
            decidedAt: null,
            responseNote: '',
          },
          $push: { history: historyEntry },
        },
        { returnDocument: 'after', runValidators: true },
      );
      if (!submitted) throw ApiError.conflict(NOT_A_DRAFT);
      await tellCoordinators(viewer, student, submitted);
      return submitted;
    }

    const created = await GraduationPlan.create({
      student: student._id,
      advisor: viewer._id,
      status: GRADUATION_PLAN_STATUS.SUBMITTED,
      submittedAt: now,
      terms,
      exitExamRequest,
      history: [historyEntry],
    });
    await tellCoordinators(viewer, student, created);
    return created;
  } catch (error) {
    // Two submits at the same moment both passed the check above: the unique index on submitted plans refuses the
    // second one.
    if (error?.code === DUPLICATE_KEY) throw ApiError.conflict(ALREADY_SUBMITTED);
    throw error;
  }
}
