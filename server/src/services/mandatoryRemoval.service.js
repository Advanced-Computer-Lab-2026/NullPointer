import AdvisingSchedule from '../models/AdvisingSchedule.js';
import MandatoryRemovalRequest from '../models/MandatoryRemovalRequest.js';
import { ApiError } from '../utils/ApiError.js';
import { codeKey } from '../utils/courseCode.js';
import {
  ADVISING_SCHEDULE_STATUS,
  MANDATORY_REMOVAL_DEFERRAL_HOURS,
  MANDATORY_REMOVAL_REASONS,
  MANDATORY_REMOVAL_STATUS,
} from '../config/constants.js';
import { isAdvisingOpen } from './preference.service.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import { advisingStudentFor, mandatoryCandidatesFor, termFor } from './advisingCourses.service.js';

// REQ-064: an Advisor asks the Coordinator to remove a mandatory course from an advising student's schedule.
// Valid cases (workbook): an incorrect mandatory designation because the student is still eligible for a first or
// second makeup, or a deferral because the student completed more than 157 hours or would take a restricted pair of
// CS, Math or Physics courses in the same term. Whether a case really applies is the Coordinator's decision (REQ-069);
// only the one rule that can be checked from the student's record is checked here.
const DEFERRAL_HOURS_THRESHOLD = MANDATORY_REMOVAL_DEFERRAL_HOURS;

const idOf = (value) => String(value?._id ?? value ?? '');

// REQ-064: students always receive a first makeup; a second makeup only when they have one or two failed courses.
// `course.sitting` is the sitting of the course's latest attempt. Returns why the makeup case does not apply, or null.
export function makeupProblem(course, mandatoryCourses) {
  if (course.sitting === 'regular' || !course.sitting) return null; // the first makeup is still available
  if (course.sitting === 'first_makeup') {
    const failed = mandatoryCourses.filter((c) => c.reason === 'failed').length;
    if (failed >= 1 && failed <= 2) return null; // the second makeup is available
    return `${course.courseCode}: the first makeup was used and a second makeup needs one or two failed courses (the student has ${failed})`;
  }
  return `${course.courseCode}: the first and second makeups were already used`;
}

const present = (request, candidate, term) => ({
  id: idOf(request),
  studentId: candidate.studentId,
  courseCode: request.courseCode,
  courseName: candidate.courseName,
  reason: request.reason,
  note: request.note,
  status: request.status,
  term: { id: idOf(term), academicYear: term.academicYear, season: term.season },
  requestedAt: request.createdAt ?? null,
});

// POST: the advisor of the student sends the request.
export async function createRemovalRequest(viewer, { studentId, termId, courseCode, reason, note }) {
  const student = await advisingStudentFor(viewer, studentId);
  const term = await termFor(termId);
  if (!term) throw ApiError.notFound('No academic term is open for advising');
  if (!isAdvisingOpen(term)) {
    throw ApiError.forbidden(
      `The advising deadline for ${term.season} ${term.academicYear} has passed. A removal can no longer be requested`,
    );
  }
  // Only while the schedule is still a draft: a request must not turn a reviewed or processed schedule into
  // Pending Approval. Without a draft the removal can still be asked for before the draft is created.
  const schedule = await AdvisingSchedule.findOne({ student: student._id, term: term._id }, 'status').lean();
  if (schedule && schedule.status !== ADVISING_SCHEDULE_STATUS.DRAFT) {
    throw ApiError.conflict(
      'A removal can only be requested while the schedule is a draft. Reopen the schedule first',
    );
  }

  const { candidates, removed } = await mandatoryCandidatesFor(student, term);
  const key = codeKey(courseCode);
  const candidate = candidates.find((c) => codeKey(c.courseCode) === key);
  if (!candidate) {
    if (removed.some((c) => codeKey(c.courseCode) === key)) {
      throw ApiError.conflict(`The removal of ${courseCode} was already approved for this term`);
    }
    throw ApiError.badRequest(`${courseCode} is not a mandatory course for ${studentId}`);
  }
  if (candidate.removalRequest?.status === MANDATORY_REMOVAL_STATUS.PENDING) {
    throw ApiError.conflict(
      `A removal request for ${candidate.courseCode} is already waiting for the Coordinator`,
    );
  }
  if (reason === MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY) {
    const problem = makeupProblem(candidate, [...candidates, ...removed]);
    if (problem) throw ApiError.badRequest(problem, [{ path: 'reason', message: problem }]);
  }
  if (
    reason === MANDATORY_REMOVAL_REASONS.DEFERRAL_OVER_157_HOURS &&
    !((student.completedHours ?? 0) > DEFERRAL_HOURS_THRESHOLD)
  ) {
    throw ApiError.badRequest(
      `This reason needs more than ${DEFERRAL_HOURS_THRESHOLD} completed hours. ${studentId} has ${student.completedHours ?? 0}`,
      [{ path: 'reason', message: `The student has not completed more than ${DEFERRAL_HOURS_THRESHOLD} hours` }],
    );
  }

  let request;
  try {
    request = await MandatoryRemovalRequest.create({
      student: student._id,
      term: term._id,
      courseCode: candidate.courseCode, // the stored spelling of the code
      reason,
      note,
      requestedBy: viewer._id,
      status: MANDATORY_REMOVAL_STATUS.PENDING,
      history: [{ action: 'requested', by: viewer._id, note }],
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw ApiError.conflict(
        `A removal request for ${candidate.courseCode} is already waiting for the Coordinator`,
      );
    }
    throw err;
  }

  // After the request is saved: the student is now "Pending Approval", and the Coordinators hear about it.
  // Neither may undo the request, so a failure here is only logged.
  try {
    await recomputeWorkflowState(student._id);
  } catch (err) {
    console.error('mandatory removal: could not update the workflow status', err);
  }
  await notifyEvent('mandatoryRemoval.requested', {
    actor: viewer._id,
    requestId: request._id,
    advisorName: viewer.fullName,
    courseCode: candidate.courseCode,
  });

  return present(request, { studentId, courseName: candidate.courseName }, term);
}
