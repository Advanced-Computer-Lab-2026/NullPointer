import Course from '../models/Course.js';
import MandatoryRemovalRequest from '../models/MandatoryRemovalRequest.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { CODE_COLLATION, codeKey } from '../utils/courseCode.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { startOfLocalDay, startOfNextLocalDay } from '../utils/localDay.js';
import { paginate } from '../utils/pagination.js';
import { MANDATORY_REMOVAL_REASONS, MANDATORY_REMOVAL_STATUS, ROLES } from '../config/constants.js';
import { isAdvisingOpen } from './preference.service.js';
import { notifyEvent } from './notification.service.js';
import { recomputeWorkflowState } from './workflowState.service.js';
import { advisingStudentFor, mandatoryCandidatesFor, termFor } from './advisingCourses.service.js';

// REQ-064: an Advisor asks the Coordinator to remove a mandatory course from an advising student's schedule.
// Valid cases (workbook): an incorrect mandatory designation because the student is still eligible for a first or
// second makeup, or a deferral because the student completed more than 157 hours or would take a restricted pair of
// CS, Math or Physics courses in the same term. Whether a case really applies is the Coordinator's decision (REQ-069);
// only the one rule that can be checked from the student's record is checked here.
// TODO: ask Khalid to move this number to constants.js (it is "the Sprint 2 block", which is not ours to edit).
export const DEFERRAL_HOURS_THRESHOLD = 157;

// const idOf = (value) => String(value?._id ?? value ?? '');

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

// ---------------------------------------------------------------------------------------------------------------
// REQ-065 to 067: the Coordinator's list of removal requests
// ---------------------------------------------------------------------------------------------------------------

const LIST_POPULATE = [
  {
    path: 'student',
    select: 'studentId user',
    populate: { path: 'user', select: 'fullName email' },
  },
  { path: 'term', select: 'academicYear season' },
  { path: 'requestedBy', select: 'fullName email' },
];

// A course code is found however it is typed: "CSEN 301", "csen301" and "CSEN  301" all match "CSEN 301".
const looseCodePattern = (text) =>
  new RegExp(
    escapeRegex(text)
      .replace(/\s+/g, '\\s*')
      .replace(/([A-Za-z])(?=\d)|(\d)(?=[A-Za-z])/g, '$&\\s*'),
    'i',
  );

// REQ-066: one search box for a student ID, a course code, or the requesting Advisor's name or GUC email (part of any).
async function searchFilter(text) {
  const plain = new RegExp(escapeRegex(text), 'i');
  const [students, advisors] = await Promise.all([
    Student.find({ studentId: plain }, '_id').lean(),
    User.find({ role: ROLES.ADVISOR, $or: [{ fullName: plain }, { email: plain }] }, '_id').lean(),
  ]);
  return {
    $or: [
      { courseCode: looseCodePattern(text) },
      { student: { $in: students.map((student) => student._id) } },
      { requestedBy: { $in: advisors.map((advisor) => advisor._id) } },
    ],
  };
}

const idOf = (value) => String(value?._id ?? value ?? '');

function presentListed(request, courseNames) {
  return {
    id: idOf(request),
    status: request.status,
    reason: request.reason,
    note: request.note,
    decisionNote: request.decisionNote ?? null,
    courseCode: request.courseCode,
    courseName: courseNames.get(codeKey(request.courseCode)) ?? null,
    student: {
      studentId: request.student?.studentId ?? '',
      fullName: request.student?.user?.fullName ?? '',
    },
    advisor: request.requestedBy
      ? {
          id: idOf(request.requestedBy),
          fullName: request.requestedBy.fullName ?? '',
          email: request.requestedBy.email ?? '',
        }
      : null,
    term: request.term
      ? { id: idOf(request.term), label: `${request.term.season} ${request.term.academicYear}` }
      : null,
    createdAt: request.createdAt ?? null,
    decidedAt: request.decidedAt ?? null,
  };
}

// GET (Coordinator): one page of removal requests, newest first. Everything optional, and the filters combine:
//   q                      REQ-066 search: student ID, course code, or the Advisor's name or GUC email
//   advisorId              REQ-067 the Advisor who sent the request
//   status                 REQ-067 pending, approved or rejected
//   dateFrom, dateTo       REQ-067 the day it was submitted ("YYYY-MM-DD", Cairo days, both included)
export async function listRemovalRequests(viewer, query, { page, limit }) {
  if (viewer.role !== ROLES.COORDINATOR) {
    throw ApiError.forbidden('Only a Coordinator can see the removal requests');
  }

  const filter = {};
  const { q, advisorId, status, dateFrom, dateTo } = query;
  if (advisorId) filter.requestedBy = advisorId;
  if (status) filter.status = status;
  if (dateFrom || dateTo) {
    filter.createdAt = {};
    if (dateFrom) filter.createdAt.$gte = startOfLocalDay(dateFrom);
    if (dateTo) filter.createdAt.$lt = startOfNextLocalDay(dateTo);
  }
  const text = String(q ?? '').trim();
  if (text) Object.assign(filter, await searchFilter(text));

  const { items, meta } = await paginate(MandatoryRemovalRequest, filter, {
    page,
    limit,
    sort: { createdAt: -1, _id: -1 },
    populate: LIST_POPULATE,
  });
  if (!items.length) return { items: [], meta };

  // the course names, for the courses on this page only
  const courses = await Course.find({ code: { $in: [...new Set(items.map((item) => item.courseCode))] } }, 'code name', {
    collation: CODE_COLLATION,
  }).lean();
  const courseNames = new Map(courses.map((course) => [codeKey(course.code), course.name]));
  return { items: items.map((item) => presentListed(item, courseNames)), meta };
}
