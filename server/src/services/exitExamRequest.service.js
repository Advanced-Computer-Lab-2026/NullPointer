import ExitExamRequest from '../models/ExitExamRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { codeKey } from '../utils/courseCode.js';
import { EXIT_EXAM_STATUS, ROLES } from '../config/constants.js';
import { findViewableStudent, getAcademicHistory } from './academicHistory.service.js';
import { exitExamCovers } from './graduationPlanRules.js';
import { findApprovedExitExam } from './graduationPlan.service.js';
import { notifyEvent } from './notification.service.js';

// REQ-108: an advisor requests an exit exam for ONE failed remaining course of an advising student. Any advisor may ask
// for any advising student, like creating a graduation plan (REQ-103), so the student's assigned advisor is not checked.
// The Coordinator decides in REQ-109: neither the graduation plan nor whether the course "can be placed" is looked at.

export const ALREADY_APPROVED = 'This student already has an approved exit exam';
export const ALREADY_PENDING = 'You already have a pending exit exam request for this student';

export async function createExitExamRequest(viewer, { studentId, courseCode, reason }) {
  if (viewer.role !== ROLES.ADVISOR) {
    throw ApiError.forbidden('Only advisors can request an exit exam');
  }

  // 1. The student: 404 when unknown, 403 when the user is not an advising student.
  const student = await findViewableStudent(viewer, studentId);

  // 2. The course must be one of the student's FAILED remaining courses. The student may have other failed courses.
  // exitExamCovers with no terms only asks that: "is this a failed remaining course?".
  const { remainingCourses, remainingNote } = await getAcademicHistory(viewer, studentId);
  if (remainingNote) throw ApiError.badRequest(remainingNote);
  if (!exitExamCovers({ exitExamCourseCode: courseCode, remainingCourses, terms: [] })) {
    throw ApiError.badRequest(`${courseCode} is not a failed remaining course of this student`);
  }
  const course = remainingCourses.find((item) => codeKey(item.code) === codeKey(courseCode));

  // 3. An approved exit exam, from ANY advisor, closes the student.
  if (await findApprovedExitExam(student._id)) throw ApiError.conflict(ALREADY_APPROVED);

  // 4. One pending request per advisor and student, for any course. Another advisor's pending request and a rejected
  // request never block.
  const pending = await ExitExamRequest.findOne({
    student: student._id,
    advisor: viewer._id,
    status: EXIT_EXAM_STATUS.PENDING,
  }).lean();
  if (pending) throw ApiError.conflict(ALREADY_PENDING);

  const request = await ExitExamRequest.create({
    student: student._id,
    advisor: viewer._id,
    courseCode: course.code,
    reason,
    status: EXIT_EXAM_STATUS.PENDING,
    history: [{ status: EXIT_EXAM_STATUS.PENDING, by: viewer._id, at: new Date() }],
  });

  // REQ-120: the Coordinators hear that a request waits for them. notifyEvent never throws, so the saved request
  // is returned whatever happens to the notification.
  await notifyEvent('exitExam.requested', {
    actor: viewer._id,
    requestId: request._id,
    advisorName: viewer.fullName,
    courseCode: course.code,
  });
  return request;
}
