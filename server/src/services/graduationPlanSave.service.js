import GraduationPlan from '../models/GraduationPlan.js';
import { ApiError } from '../utils/ApiError.js';
import { GRADUATION_PLAN_STATUS, ROLES } from '../config/constants.js';
import { findViewableStudent, getAcademicHistory } from './academicHistory.service.js';
import { checkPlanTerms, exitExamCovers } from './graduationPlanRules.js';
import {
  DRAFT_EXISTS,
  NO_TERM_LEFT,
  blockedMessage,
  findApprovedExitExam,
  plannedTermsFor,
} from './graduationPlan.service.js';

// REQ-103: create a graduation plan as a draft. (Updating a draft is in graduationPlanUpdate.service.js.)
// The advisor puts remaining courses in the student's remaining terms; checkPlanTerms (graduationPlanRules.js) checks
// seasons, prerequisites and credit-hour limits. Saving does NOT need every remaining course to be assigned: a draft may
// be unfinished. The completeness check (`requireComplete`) is kept in the rules for the requirement that needs it.
// Any advisor may create a plan for any advising student.

// `terms` = [{ season, semester, courseCodes }]: the advisor's choice so far.
export async function createGraduationPlan(
  viewer,
  studentId,
  { terms: requestedTerms = [], coveredByExitExam = false } = {},
) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can create a graduation plan');
  }

  // Any advisor may plan for any advising student (findViewableStudent refuses other students).
  const student = await findViewableStudent(viewer, studentId);

  // 1. The courses the student still needs (REQ-054).
  const { remainingCourses, remainingNote } = await getAcademicHistory(viewer, studentId);
  if (remainingNote) throw ApiError.badRequest(remainingNote);
  if (remainingCourses.length === 0) {
    throw ApiError.badRequest('This student has no remaining courses');
  }

  // 2. One draft per advisor and student: pressing "Create plan" twice must not make two drafts.
  const existing = await GraduationPlan.findOne({
    student: student._id,
    advisor: viewer._id,
    status: GRADUATION_PLAN_STATUS.DRAFT,
  }).lean();

  if (existing) throw ApiError.conflict(DRAFT_EXISTS);

  // A plan of this advisor that is already submitted, or an accepted plan of ANY advisor, closes the student. A draft
  // or a submitted plan of another advisor does not block this advisor.
  const blocking = await GraduationPlan.findOne({
    student: student._id,
    $or: [
      { status: GRADUATION_PLAN_STATUS.ACCEPTED },
      { advisor: viewer._id, status: GRADUATION_PLAN_STATUS.SUBMITTED },
    ],
  }).lean();
  if (blocking) throw ApiError.conflict(blockedMessage(blocking));

  // 3. The terms still ahead of the student, with their limits.
  const plannedTerms = await plannedTermsFor(student);
  if (plannedTerms.length === 0) throw ApiError.badRequest(NO_TERM_LEFT);

  // 4. An approved exit exam may replace the one failed course (REQ-108 and 109 create and decide the request).
  const approved = await findApprovedExitExam(student._id);

  // 5. Check the advisor's choice: seasons, prerequisites and hours respected. Unassigned courses are allowed.
  const { terms } = checkPlanTerms({
    requestedTerms,
    remainingCourses,
    plannedTerms,
    requireComplete: false,
    exitExamCourseCode: approved?.courseCode ?? null,
  });

  // 6. Save the plan as a private draft. The request is linked only when the exit exam really replaced a course.
  try {
    return await GraduationPlan.create({
      student: student._id,
      advisor: viewer._id,
      status: GRADUATION_PLAN_STATUS.DRAFT,
      terms,
      // Linked only when the advisor marked the course as covered AND the exam really can replace it: a failed
      // remaining course that is not placed in a term. The client's flag alone is never enough.
      exitExamRequest:
        coveredByExitExam &&
        approved &&
        exitExamCovers({ exitExamCourseCode: approved.courseCode, remainingCourses, terms })
          ? approved._id
          : null,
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
    // Two requests at the same moment can both pass the check above; the unique draft index catches it.
    if (error?.code === 11000) throw ApiError.conflict(DRAFT_EXISTS);
    throw error;
  }
}
