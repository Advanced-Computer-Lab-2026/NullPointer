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
// only the rules that can be checked from the student's record are checked here: the 157 hours for a deferral, and the
// makeups for a makeup-eligibility request. The restricted pair is left to the Coordinator.
// The list of requests for the Coordinator (REQ-065 to 067) is in mandatoryRemovalList.service.js.

const idOf = (value) => String(value?._id ?? value ?? '');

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

  // The draft is what the removal changes, so it is requested while the schedule is still a draft (or not created yet).
  const schedule = await AdvisingSchedule.findOne({ student: student._id, term: term._id }).lean();
  if (schedule && schedule.status !== ADVISING_SCHEDULE_STATUS.DRAFT) {
    throw ApiError.conflict(
      `A removal can only be requested while the schedule is a draft (this one is ${String(schedule.status).replace(/_/g, ' ')}). Reopen it first`,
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
  if (
    reason === MANDATORY_REMOVAL_REASONS.DEFERRAL_OVER_157_HOURS &&
    !((student.completedHours ?? 0) > MANDATORY_REMOVAL_DEFERRAL_HOURS)
  ) {
    throw ApiError.badRequest(
      `This reason needs more than ${MANDATORY_REMOVAL_DEFERRAL_HOURS} completed hours. ${studentId} has ${student.completedHours ?? 0}`,
      [{ path: 'reason', message: `The student has not completed more than ${MANDATORY_REMOVAL_DEFERRAL_HOURS} hours` }],
    );
  }

  if (reason === MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY && candidate.reason === 'failed') {
    // Every failed course gets a first makeup. A second makeup only when the student has one or two failed courses.
    if (candidate.sitting === 'second_makeup') {
      throw ApiError.badRequest(
        `${candidate.courseCode}: the first and second makeups were already used, so makeup eligibility does not apply`,
        [{ path: 'reason', message: 'Both makeups were already used for this course' }],
      );
    }
    // a failed course taken out by an approved removal is still a failed course, so it is counted too
    const failedCourses = [...candidates, ...removed].filter((c) => c.reason === 'failed').length;
    if (candidate.sitting === 'first_makeup' && failedCourses > 2) {
      throw ApiError.badRequest(
        `${candidate.courseCode} had its first makeup, and a second makeup needs one or two failed courses (the student has ${failedCourses})`,
        [{ path: 'reason', message: 'A second makeup needs one or two failed courses' }],
      );
    }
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
